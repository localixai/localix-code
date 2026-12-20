//! What a stream's handshake asks the keeper: which device a browser's key (or another machine's)
//! is, read from the files anew for each handshake (S1: a revoke that returned refuses the next
//! connection, with no wait for the folder's watch), the invite of a nameplate (taken once), and
//! making a paired browser or machine a device. Files are read and written off the task.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use crate::access_log::{AccessEvent, Via};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::relay::Admission;
use localixd_core::{Level, Log};
use localixd_link::frames::Client;

use super::keeper::{Keeper, blocking};
use super::{Ask, files};
use crate::devices::KeyRefusal;
use crate::log::Logger;

/// How long a handshake waits for access's files to be read before it is refused.
const READ_WITHIN: Duration = Duration::from_secs(5);

impl Keeper {
    /// What a stream's handshake asks: the invite at once, from what the keeper holds; a key's
    /// device and a paired browser's grant on a task of their own, the files read anew.
    pub(super) fn answer(&mut self, ask: Ask) {
        match ask {
            Ask::Identify { key, client, reply } => {
                let (home, env, log) = (self.home.clone(), self.env.clone(), self.log);
                let vouched = Vouched::of(self.admits, client);
                tokio::spawn(async move {
                    let found = identify(home.clone(), env.clone(), log, &key).await;
                    let found = match settle(vouched, found) {
                        Next::Admit => admit(home, env, log, key).await,
                        Next::Answer(found) => found,
                    };
                    drop(reply.send(found));
                });
            }
            Ask::Grant { device, reply } => {
                let (home, env) = (self.home.clone(), self.env.clone());
                tokio::spawn(async move {
                    let read = blocking(move || {
                        crate::devices::read_view(&home, &env).map_err(|error| error.to_string())
                    });
                    let read = tokio::time::timeout(READ_WITHIN, read).await;
                    let grant = (read.ok().and_then(Result::ok)).and_then(|v| v.admitted(&device));
                    drop(reply.send(grant));
                });
            }
            Ask::Invite { nameplate, reply } => {
                let taken = self.invites.take(&nameplate, files::unix_millis());
                if taken.is_some() {
                    self.say(super::pairing::withdraw(&nameplate));
                }
                drop(reply.send(taken));
            }
            Ask::Enrol {
                key,
                name,
                invite,
                reply,
            } => {
                let (home, env, log) = (self.home.clone(), self.env.clone(), self.log);
                tokio::spawn(async move {
                    let by = invite.by.clone();
                    let result = blocking(move || {
                        let device =
                            crate::devices::add_browser(&home, &key, &name, &invite.profile)
                                .map_err(|error| error.to_string())?;
                        let view = crate::devices::read_view(&home, &env)
                            .map_err(|error| error.to_string())?;
                        let grant = view.grants.into_iter().find(|grant| grant.device == device);
                        grant.ok_or_else(|| format!("{device} is paired but has no grant"))
                    })
                    .await;
                    if let Ok(grant) = &result {
                        log.access(&AccessEvent::Paired {
                            device: grant.device.to_string(),
                            via: Via::Link,
                            reason: format!("invited by {by}"),
                        });
                    }
                    drop(reply.send(result));
                });
            }
        }
    }
}

/// Whether the account vouches for a stream's client now: the machine admits by account and the
/// relay said the stream is a member's (`{"client":"member"}`). A guest's stream (`/v1/reach`,
/// `/v1/pair`), one with no word (an older relay, a page's own stream on the port) and every
/// stream of a machine that admits by the log are not vouched for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Vouched {
    /// A member's stream on a machine that admits by account.
    Yes,
    /// Any other.
    No,
}

impl Vouched {
    /// Whether the account vouches, by how the machine admits and whose the stream is.
    pub(super) fn of(admits: Admission, client: Client) -> Self {
        if admits == Admission::Account && client == Client::Member {
            Self::Yes
        } else {
            Self::No
        }
    }
}

/// What a handshake's key comes to.
#[derive(Debug)]
pub(super) enum Next {
    /// A new key on a stream the account vouches for: made a device of the account.
    Admit,
    /// This answer.
    Answer(Result<DeviceGrant, KeyRefusal>),
}

/// The one rule for a device of the account (`docs/trust.md`, "By account"): being one is the
/// live condition of each stream, not a standing the device keeps. A key the files do not hold is
/// let in by account only where the account vouches; a device once let in by account is let in
/// again only where it vouches again, and anywhere else its key is refused as an unknown one is
/// (signed out of the account, its token revoked, a guest's stream, the machine back to the log).
/// Every other device, and a revoked one, is what the files say.
pub(super) fn settle(vouched: Vouched, found: Result<DeviceGrant, KeyRefusal>) -> Next {
    match (vouched, found) {
        (Vouched::Yes, Err(KeyRefusal::UnknownKey)) => Next::Admit,
        (Vouched::No, Ok(grant)) if crate::devices::is_by_account(&grant.device) => {
            Next::Answer(Err(KeyRefusal::UnknownKey))
        }
        (Vouched::Yes | Vouched::No, found) => Next::Answer(found),
    }
}

/// The grant of the device `key` is, as access's files say now: read anew for each handshake,
/// never from a view kept since the last change the watch saw. Files that do not read in time
/// let nobody in, as on the TCP port, and are said.
async fn identify(
    home: PathBuf,
    env: BTreeMap<String, String>,
    log: Logger,
    key: &[u8; 32],
) -> Result<DeviceGrant, KeyRefusal> {
    let read = blocking(move || {
        crate::devices::read_view(&home, &env).map_err(|error| said(error.unpathed()))
    });
    let said = match tokio::time::timeout(READ_WITHIN, read).await {
        Ok(Ok(view)) => return view.device_of(key),
        Ok(Err(error)) => error,
        Err(_late) => "access's files did not read in time".to_owned(),
    };
    log.write(&Log::new(Level::Warn, "access.unreadable").with("error", said));
    Err(KeyRefusal::UnknownKey)
}

/// A files' error as a log line says it: its kind and its cause, never the path, which names the
/// person's home (S7).
pub(super) fn said((kind, cause): (&str, String)) -> String {
    format!("{kind}: {cause}")
}

/// Lets the key the relay brought in as a device of the account (`crate::devices::admit_by_account`)
/// and answers its grant, said in `access.log`; refused unknown when the files do not take it.
async fn admit(
    home: PathBuf,
    env: BTreeMap<String, String>,
    log: Logger,
    key: [u8; 32],
) -> Result<DeviceGrant, KeyRefusal> {
    let admitted = blocking(move || {
        crate::devices::admit_by_account(&home, &key).map_err(|error| said(error.unpathed()))?;
        let view =
            crate::devices::read_view(&home, &env).map_err(|error| said(error.unpathed()))?;
        view.device_of(&key).map_err(|refused| refused.to_string())
    })
    .await;
    match admitted {
        Ok(grant) => {
            log.access(&AccessEvent::Paired {
                device: grant.device.to_string(),
                via: Via::Link,
                reason: "a device of the account".to_owned(),
            });
            Ok(grant)
        }
        Err(said) => {
            log.write(&Log::new(Level::Warn, "access.by_account_failed").with("error", said));
            Err(KeyRefusal::UnknownKey)
        }
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken run is the test's failure"
)]
mod tests;
