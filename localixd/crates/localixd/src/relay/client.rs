//! The relay's client side, as `serve` keeps it while the relay is on: the account's machines
//! listed (`GET /v1/machines` with the account's token), one paired by its code, and a local
//! client carried to a paired one. Each call reads the token as it is now (`crate::account`), so
//! a sign-in, a refresh and a sign-out reach it with no restart; nothing here is kept but the
//! pins (`machines.json`).

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::account::{AuthSnapshot, AuthState};
use localixd_contracts::ext::machines::{
    AccountMachine, MachineId, MachinesListResult, MachinesPairResult,
};
use localixd_contracts::relay::RelayUrl;
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;
use localixd_core::{AccountAnswer, Level, Log};
use localixd_e2e::device::DeviceKey;
use localixd_e2e::{Fingerprint, KeyPair, PairingCode, PublicKey};
use localixd_link::frames;
use localixd_transport::Lines;
use tokio::sync::watch;

use super::connect::{TOKEN_REFUSED, Unreached, connect};
use super::pairing::{PAIRING_WITHIN, Pairing, pair};
use super::{Admission, pins, pipe};
use crate::log::Logger;

/// What a machines call is told while signed out.
const SIGNED_OUT: &str = "not signed in: localixd login signs this machine in to its account";
/// The most bytes of the relay's list: 16 machines' entries, with room.
const LIST_MOST: u64 = 256 * 1024;
/// How long a call waits for the relay's first token while signed in.
const TOKEN_WITHIN: Duration = Duration::from_secs(15);
/// How long the relay may take to list the machines.
const LIST_WITHIN: Duration = Duration::from_secs(15);

/// The relay client: cheap to clone, one per call.
#[derive(Debug, Clone)]
pub struct Machines {
    home: PathBuf,
    relay: RelayUrl,
    token: watch::Receiver<Option<Secret>>,
    account: watch::Receiver<AuthSnapshot>,
    identity: Arc<KeyPair>,
    admission: Admission,
    /// This machine's device id, left out of the list.
    own: String,
    http: localixd_http::Client,
    log: Logger,
}

/// What [`Machines::new`] is made of besides the folder and the log.
pub struct MachinesSetup {
    /// The relay.
    pub relay: RelayUrl,
    /// The account's token for it, as it changes.
    pub token: watch::Receiver<Option<Secret>>,
    /// Where the sign-in stands, as it changes.
    pub account: watch::Receiver<AuthSnapshot>,
    /// The daemon's Noise key.
    pub identity: Arc<KeyPair>,
    /// The daemon's device key.
    pub device: Arc<DeviceKey>,
}

impl Machines {
    /// The client of `setup`'s relay for the daemon folder `home`.
    #[must_use]
    pub fn new(home: PathBuf, setup: MachinesSetup, log: Logger) -> Self {
        Self {
            home,
            admission: Admission::new(&setup.relay, Arc::clone(&setup.device)),
            own: setup.device.id(),
            relay: setup.relay,
            token: setup.token,
            account: setup.account,
            identity: setup.identity,
            http: localixd_http::Client::new(LIST_WITHIN),
            log,
        }
    }

    /// The relay's token now. Signed in with none yet (a `serve` just started, its first
    /// refresh on the way), the next one is waited for, up to [`TOKEN_WITHIN`].
    async fn token(&self) -> Option<Secret> {
        let mut token = self.token.clone();
        let now = token.borrow_and_update().clone();
        if now.is_some() {
            return now;
        }
        if self.account.borrow().state != Open::Known(AuthState::SignedIn) {
            return None;
        }
        let waited = tokio::time::timeout(TOKEN_WITHIN, token.wait_for(Option::is_some)).await;
        waited.ok()?.ok().and_then(|now| now.clone())
    }

    /// `_ai.localix/machines/list`: the account's machines online, this one left out, each
    /// paired when the key pinned here is the one it says now.
    pub async fn list(&self) -> AccountAnswer {
        let Some(token) = self.token().await else {
            return AccountAnswer::Refused(SIGNED_OUT.to_owned());
        };
        let url = self.relay.machines();
        let (status, body) = match self.http.get_bearer(&url, token.expose(), LIST_MOST).await {
            Ok(answer) => answer,
            Err(error) => return AccountAnswer::Failed(format!("the relay: {error}")),
        };
        match status {
            200 => {}
            401 => return AccountAnswer::Refused(TOKEN_REFUSED.to_owned()),
            status => return AccountAnswer::Failed(format!("the relay answered {status}")),
        }
        let listed = match frames::machines(&body) {
            Ok(listed) => listed,
            Err(why) => return AccountAnswer::Failed(format!("the relay's list: {why}")),
        };
        let home = self.home.clone();
        let pins = match tokio::task::spawn_blocking(move || pins::read(&home)).await {
            Ok(Ok(pins)) => pins,
            Ok(Err(why)) => return AccountAnswer::Failed(why),
            Err(error) => return AccountAnswer::Failed(error.to_string()),
        };
        let machines = listed
            .into_iter()
            .filter(|listed| listed.device != self.own)
            .filter_map(|listed| {
                let paired = pins.get(&listed.device) == Some(&listed.noise);
                Some(AccountMachine {
                    device: MachineId::try_from(listed.device).ok()?,
                    name: listed.name,
                    hostname: listed.hostname,
                    version: listed.version,
                    since: listed
                        .since
                        .and_then(|since| Timestamp::try_from(since).ok()),
                    paired,
                })
            })
            .collect();
        AccountAnswer::Machines(Box::new(MachinesListResult {
            machines,
            meta: None,
        }))
    }

    /// `_ai.localix/machines/pair`: `device` paired by `code`, its key pinned once it answered.
    pub async fn pair(&self, device: MachineId, code: &str) -> AccountAnswer {
        let Ok(code) = PairingCode::parse(code) else {
            return AccountAnswer::Unusable(
                "not a code: it is 12 letters and digits, XXXX-XXXX-XXXX".to_owned(),
            );
        };
        if device.as_str() == self.own {
            return AccountAnswer::Unusable("that is this machine".to_owned());
        }
        let Some(token) = self.token().await else {
            return AccountAnswer::Refused(SIGNED_OUT.to_owned());
        };
        let name = crate::machine::facts().await.map_or_else(
            || "localixd".to_owned(),
            |facts| facts.name.as_str().to_owned(),
        );
        let paired = tokio::time::timeout(PAIRING_WITHIN, async {
            let socket = connect(&self.relay, token.expose(), &self.admission, &device).await?;
            Ok(pair(socket, &self.identity, &name, &code).await)
        })
        .await;
        let key = match paired {
            Ok(Ok(Pairing::Paired(key))) => key,
            Ok(Ok(Pairing::NotTaken)) => {
                return AccountAnswer::Refused(format!(
                    "machine {device} did not take the code: localixd devices add on it shows a \
                     new one, held ten minutes"
                ));
            }
            Ok(Ok(Pairing::Unreached(unreached)) | Err(unreached)) => {
                return unreached_answer(&unreached, &device);
            }
            Err(_late) => {
                return AccountAnswer::Failed(format!("machine {device} did not answer in time"));
            }
        };
        self.pinned(device, &key, &name).await
    }

    /// Pins `key` for `device` and says it.
    async fn pinned(&self, device: MachineId, key: &PublicKey, name: &str) -> AccountAnswer {
        let (home, id, bytes) = (self.home.clone(), device.to_string(), *key.as_bytes());
        let pinned_as = name.to_owned();
        let written =
            tokio::task::spawn_blocking(move || pins::pin(&home, &id, &bytes, &pinned_as)).await;
        match written {
            Ok(Ok(())) => {}
            Ok(Err(why)) => return AccountAnswer::Failed(why),
            Err(error) => return AccountAnswer::Failed(error.to_string()),
        }
        self.log
            .write(&Log::new(Level::Info, "machines.paired").with("device", device.as_str()));
        AccountAnswer::Paired(Box::new(MachinesPairResult {
            device,
            fingerprint: Fingerprint::of(key).to_string(),
            meta: None,
        }))
    }

    /// Carries a local client's `lines` to `device`: `IK` to its pinned key, then sealed both
    /// ways (`localixd acp --machine`).
    pub async fn carry(&self, device: MachineId, (mut to_client, mut from_client): Lines) {
        let Some(first) = pipe::first_line(&mut from_client).await else {
            return;
        };
        let opened = async {
            let home = self.home.clone();
            let pins = tokio::task::spawn_blocking(move || pins::read(&home))
                .await
                .map_err(|error| error.to_string())??;
            let pinned = pins.get(device.as_str()).ok_or_else(|| {
                format!(
                    "machine {device} is not paired here: localixd machines pair {device} <code>"
                )
            })?;
            let pinned = PublicKey::from_slice(pinned).map_err(|error| error.to_string())?;
            let token = self.token().await.ok_or_else(|| SIGNED_OUT.to_owned())?;
            let mut socket = connect(&self.relay, token.expose(), &self.admission, &device)
                .await
                .map_err(|unreached| unreached.words(&device))?;
            let keys = (self.identity.as_ref(), &pinned);
            let channel = pipe::open((&mut socket.0, &mut socket.1), keys, &first, &device).await?;
            Ok::<_, String>((socket, channel))
        };
        match tokio::time::timeout(PAIRING_WITHIN, opened).await {
            Ok(Ok((socket, channel))) => {
                pipe::carry((to_client, from_client), socket, channel).await;
            }
            Ok(Err(words)) => pipe::refuse(&mut to_client, &first, &words).await,
            Err(_late) => {
                let words = format!("machine {device} did not answer in time");
                pipe::refuse(&mut to_client, &first, &words).await;
            }
        }
    }
}

/// A machines call's answer for a machine not reached: a machine that is not online or a token
/// refused is the person's to put right (`-32600`); anything else failed.
fn unreached_answer(unreached: &Unreached, device: &MachineId) -> AccountAnswer {
    match unreached {
        Unreached::Offline | Unreached::Token => AccountAnswer::Refused(unreached.words(device)),
        Unreached::Failed(_) => AccountAnswer::Failed(unreached.words(device)),
    }
}
