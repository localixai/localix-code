//! The relay's client side, as `serve` keeps it while the relay is on: the account's machines
//! listed (`GET /v1/machines` with the account's token), each only while the account's trust log
//! holds it with the key it says, and a local client carried to one, end-to-end encrypted to the
//! Noise key the log holds for it (`crate::trust`). Each call reads the token as it is now
//! (`crate::account`), so a sign-in, a refresh and a sign-out reach it with no restart; nothing
//! is kept here.

use std::sync::Arc;
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::account::{AuthSnapshot, AuthState};
use localixd_contracts::ext::machines::{AccountMachine, MachineId, MachinesListResult};
use localixd_contracts::relay::RelayUrl;
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;
use localixd_core::AccountAnswer;
use localixd_e2e::device::DeviceKey;
use localixd_e2e::{KeyPair, PublicKey};
use localixd_link::frames;
use localixd_transport::Lines;
use tokio::sync::watch;

use super::connect::{TOKEN_REFUSED, connect};
use super::{Admission, pipe};
use crate::trust::TrustHandle;

/// What a machines call is told while signed out.
const SIGNED_OUT: &str = "not signed in: localixd login signs this machine in to its account";
/// The most bytes of the relay's list: 16 machines' entries, with room.
const LIST_MOST: u64 = 256 * 1024;
/// How long a call waits for the relay's first token while signed in.
const TOKEN_WITHIN: Duration = Duration::from_secs(15);
/// How long the relay may take to list the machines.
const LIST_WITHIN: Duration = Duration::from_secs(15);
/// How long reaching another machine may take, from the dial to its answer.
const CARRY_WITHIN: Duration = Duration::from_secs(30);

/// The relay client: cheap to clone, one per call.
#[derive(Debug, Clone)]
pub struct Machines {
    relay: RelayUrl,
    token: watch::Receiver<Option<Secret>>,
    account: watch::Receiver<AuthSnapshot>,
    identity: Arc<KeyPair>,
    admission: Admission,
    /// This machine's device id, left out of the list.
    own: String,
    http: localixd_http::Client,
    trust: TrustHandle,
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
    /// The account's trust log: who the machines are, and their keys.
    pub trust: TrustHandle,
}

impl Machines {
    /// The client of `setup`'s relay.
    #[must_use]
    pub fn new(setup: MachinesSetup) -> Self {
        Self {
            admission: Admission::new(&setup.relay, Arc::clone(&setup.device)),
            own: setup.device.id(),
            relay: setup.relay,
            token: setup.token,
            account: setup.account,
            identity: setup.identity,
            http: localixd_http::Client::new(LIST_WITHIN),
            trust: setup.trust,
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

    /// `_ai.localix/machines/list`: the account's machines online that its trust log holds
    /// with the Noise key they say now, this one left out.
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
        let machines = listed
            .into_iter()
            .filter(|listed| listed.device != self.own)
            .filter(|listed| self.trust.noise_of(&listed.device) == Some(listed.noise))
            .filter_map(|listed| {
                Some(AccountMachine {
                    device: MachineId::try_from(listed.device).ok()?,
                    name: listed.name,
                    hostname: listed.hostname,
                    version: listed.version,
                    since: listed
                        .since
                        .and_then(|since| Timestamp::try_from(since).ok()),
                })
            })
            .collect();
        AccountAnswer::Machines(Box::new(MachinesListResult {
            machines,
            meta: None,
        }))
    }

    /// Carries a local client's `lines` to `device`: `IK` to the Noise key the account's trust
    /// log holds for it, then sealed both ways (`localixd acp --machine`).
    pub async fn carry(&self, device: MachineId, (mut to_client, mut from_client): Lines) {
        let Some(first) = pipe::first_line(&mut from_client).await else {
            return;
        };
        let opened = async {
            if device.as_str() == self.own {
                return Err("that is this machine: localixd acp reaches it".to_owned());
            }
            let key = self.trust.noise_of(device.as_str()).ok_or_else(|| {
                format!(
                    "machine {device} is not in the account's trust log: localixd devices lists \
                     the devices it holds"
                )
            })?;
            let key = PublicKey::from_bytes(key);
            let token = self.token().await.ok_or_else(|| SIGNED_OUT.to_owned())?;
            let mut socket = connect(&self.relay, token.expose(), &self.admission, &device)
                .await
                .map_err(|unreached| unreached.words(&device))?;
            let keys = (self.identity.as_ref(), &key);
            let channel = pipe::open(
                (&mut socket.0, &mut socket.1),
                keys,
                (&first, &self.trust),
                &device,
            )
            .await?;
            Ok::<_, String>((socket, channel))
        };
        match tokio::time::timeout(CARRY_WITHIN, opened).await {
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
