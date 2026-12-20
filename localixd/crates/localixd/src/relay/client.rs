//! The relay's client side, as `serve` keeps it while the relay is on: the account's machines
//! listed (`GET /v1/machines` with the account's token), and a local client carried to one,
//! end-to-end encrypted to its Noise key. By the log, a machine is listed and reached only while
//! the account's trust log holds it with the key it says (`crate::trust`); by account
//! (`docs/link.md`, "Admission by account or by the log"), the relay vouches for each machine's
//! account and its key is the one the relay lists. Each call reads the token as it is now
//! (`crate::account`), so a sign-in, a refresh and a sign-out reach it with no restart, and a 401
//! says the token was refused, which the account renews; nothing is kept here.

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
    admits: localixd_contracts::relay::Admission,
    renew: crate::account::Renewer,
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
    /// The account's trust log: who the machines are, and their keys, by the log.
    pub trust: TrustHandle,
    /// How this machine admits, and so how it trusts the others: by account or by the log.
    pub admission: localixd_contracts::relay::Admission,
    /// Where a refused token is said.
    pub renew: crate::account::Renewer,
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
            admits: setup.admission,
            renew: setup.renew,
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

    /// The relay's list of the account's machines online, this one left out: by the log, only
    /// those its trust log holds with the Noise key they say now.
    async fn listed(&self) -> Result<Vec<frames::Listed>, AccountAnswer> {
        let token =
            (self.token().await).ok_or_else(|| AccountAnswer::Refused(SIGNED_OUT.into()))?;
        let url = self.relay.machines();
        let (status, body) = match self.http.get_bearer(&url, token.expose(), LIST_MOST).await {
            Ok(answer) => answer,
            Err(error) => return Err(AccountAnswer::Failed(format!("the relay: {error}"))),
        };
        match status {
            200 => {}
            401 => {
                self.renew.refused(token.expose());
                return Err(AccountAnswer::Refused(TOKEN_REFUSED.to_owned()));
            }
            status => {
                return Err(AccountAnswer::Failed(format!(
                    "the relay answered {status}"
                )));
            }
        }
        let listed = frames::machines(&body)
            .map_err(|why| AccountAnswer::Failed(format!("the relay's list: {why}")))?;
        let by_account = self.by_account();
        Ok(listed
            .into_iter()
            .filter(|listed| listed.device != self.own)
            .filter(|listed| {
                by_account || self.trust.noise_of(&listed.device) == Some(listed.noise)
            })
            .collect())
    }

    /// `_ai.localix/machines/list`: the account's machines online that this machine trusts
    /// ([`Self::listed`]), this one left out.
    pub async fn list(&self) -> AccountAnswer {
        let listed = match self.listed().await {
            Ok(listed) => listed,
            Err(refused) => return refused,
        };
        let machines = listed
            .into_iter()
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

    /// Whether this machine trusts the account's machines by account rather than by the log.
    fn by_account(&self) -> bool {
        self.admits == localixd_contracts::relay::Admission::Account
    }

    /// The Noise key `device` is reached by: the trust log's, by the log; the relay's list's, by
    /// account, where the relay vouches for its account.
    async fn noise_of(&self, device: &MachineId) -> Result<[u8; 32], String> {
        if self.by_account() {
            let listed = self.listed().await.map_err(|refused| {
                if let AccountAnswer::Refused(words) | AccountAnswer::Failed(words) = refused {
                    return words;
                }
                format!("the relay's list: {refused:?}")
            })?;
            return (listed.into_iter())
                .find(|listed| listed.device == device.as_str())
                .map(|listed| listed.noise)
                .ok_or_else(|| format!("machine {device} is not online for this account"));
        }
        self.trust.noise_of(device.as_str()).ok_or_else(|| {
            format!(
                "machine {device} is not in the account's trust log: localixd devices lists the \
                 devices it holds"
            )
        })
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
            let key = PublicKey::from_bytes(self.noise_of(&device).await?);
            let token = self.token().await.ok_or_else(|| SIGNED_OUT.to_owned())?;
            let mut socket = connect(&self.relay, token.expose(), &self.admission, &device)
                .await
                .map_err(|unreached| unreached.words(&device))?;
            let keys = (self.identity.as_ref(), &key);
            let reached = pipe::open(
                (&mut socket.0, &mut socket.1),
                keys,
                (&first, (!self.by_account()).then_some(&self.trust)),
                &device,
            )
            .await?;
            Ok::<_, String>((socket, reached))
        };
        match tokio::time::timeout(CARRY_WITHIN, opened).await {
            Ok(Ok((socket, reached))) => {
                pipe::carry((to_client, from_client), socket, reached).await;
            }
            Ok(Err(words)) => pipe::refuse(&mut to_client, &first, &words).await,
            Err(_late) => {
                let words = format!("machine {device} did not answer in time");
                pipe::refuse(&mut to_client, &first, &words).await;
            }
        }
    }
}
