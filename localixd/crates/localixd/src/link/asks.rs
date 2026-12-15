//! What a stream's handshake asks the keeper: which device a browser's key (or another machine's)
//! is, read from the files anew for each handshake (S1: a revoke that returned refuses the next
//! connection, with no wait for the folder's watch), the invite of a nameplate (taken once), and
//! making a paired browser or machine a device. Files are read and written off the task.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use crate::access_log::{AccessEvent, Via};
use localixd_contracts::access::DeviceGrant;
use localixd_core::{Level, Log};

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
            Ask::Identify { key, reply } => {
                let (home, env, log) = (self.home.clone(), self.env.clone(), self.log);
                tokio::spawn(async move {
                    drop(reply.send(identify(home, env, log, &key).await));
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

/// The grant of the device `key` is, as access's files say now: read anew for each handshake,
/// never from a view kept since the last change the watch saw. Files that do not read in time
/// let nobody in, as on the TCP port, and are said.
async fn identify(
    home: PathBuf,
    env: BTreeMap<String, String>,
    log: Logger,
    key: &[u8; 32],
) -> Result<DeviceGrant, KeyRefusal> {
    let read =
        blocking(move || crate::devices::read_view(&home, &env).map_err(|error| error.to_string()));
    let said = match tokio::time::timeout(READ_WITHIN, read).await {
        Ok(Ok(view)) => return view.device_of(key),
        Ok(Err(error)) => error,
        Err(_late) => "access's files did not read in time".to_owned(),
    };
    log.write(&Log::new(Level::Warn, "access.unreadable").with("error", said));
    Err(KeyRefusal::UnknownKey)
}
