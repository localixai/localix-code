//! The daemon's own folder followed: a change to `access.toml` or `devices.json` is read again and
//! told, as every device's grant, to the core, which closes the connections of a device no longer
//! let in. A new connection does not wait for it: its handshake reads the files anew (S1). A file is replaced by a
//! rename from `<name>.<random>.tmp`, so either name may be told: names are matched by their start.
//! No names at all means anything may have changed. A change to `account.json` or `remote.json`
//! is told to `serve`'s keepers of them ([`KeptFiles`]), which read the file again.

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_contracts::access::DeviceGrant;
use localixd_core::{Level, Log};

use super::ends::Ends;
use crate::access::ACCESS_FILE;
use crate::boot::BootError;
use crate::devices::DEVICES_FILE;
use crate::log::Logger;

/// The daemon's folder followed: where it is, the environment it is read with (`HOME` for `~`),
/// and where a file that does not read is said.
#[derive(Debug, Clone)]
pub struct AccessFollow {
    /// The daemon's folder.
    pub home: PathBuf,
    /// The daemon's environment.
    pub env: BTreeMap<String, String>,
    /// The log.
    pub log: Logger,
    /// `serve`: a `local` not let in any more has its listeners' connections closed; stdio's
    /// `local` (`acp --embedded`) stays, every call refused.
    pub serve: bool,
    /// Who hears that `account.json` or `remote.json` changed: `serve`'s keepers, so a sign-in
    /// or a switch written by a command with no `serve` to hand it to reaches the one that runs.
    pub kept: Option<KeptFiles>,
    /// The wall clock the days of `expires` are read by, in milliseconds after the Unix epoch.
    pub wall: fn() -> u64,
}

/// The keepers of the daemon's own files besides access's.
#[derive(Debug, Clone)]
pub struct KeptFiles {
    /// The sign-in's keeper (`account.json`).
    pub account: crate::account::AccountKeeper,
    /// The remote access switch (`remote.json`), while the relay is on.
    pub remote: Option<crate::remote::RemoteHandle>,
}

impl AccessFollow {
    /// Tells the keepers whose files may be among `names` (none: anything may have changed).
    pub(super) fn kept_changed(&self, names: Option<&[String]>) {
        let Some(kept) = &self.kept else { return };
        if names_any(names, &[crate::account::ACCOUNT_FILE]) {
            kept.account.kept_changed();
        }
        if let Some(remote) = &kept.remote
            && names_any(names, &[crate::remote::REMOTE_FILE])
        {
            remote.file_changed();
        }
    }
}

/// Whether `names` may include one of `files`.
fn names_any(names: Option<&[String]>, files: &[&str]) -> bool {
    names.is_none_or(|names| {
        names
            .iter()
            .any(|name| files.iter().any(|file| name.starts_with(file)))
    })
}

impl AccessFollow {
    /// Whether access's files may be among `names` (none: anything may have changed).
    pub(super) fn among(names: Option<&[String]>) -> bool {
        names_any(names, &[ACCESS_FILE, DEVICES_FILE])
    }

    /// What access's files say now; `None` when they do not read, said in the log.
    async fn read(&self) -> Option<Read> {
        (self.try_read().await)
            .inspect_err(|unread| self.say(unread))
            .ok()
    }

    /// What access's files say now, or why they do not read.
    pub(super) async fn try_read(&self) -> Result<Read, Unread> {
        let (home, env, now) = (self.home.clone(), self.env.clone(), (self.wall)());
        let read =
            tokio::task::spawn_blocking(move || crate::devices::read_view_at(&home, &env, now))
                .await;
        match read {
            Ok(Ok(view)) => {
                let ends = view.ends.as_ref().and_then(|day| Ends::of(day, now));
                let grants = view.told(self.serve);
                Ok(Read { grants, ends })
            }
            Ok(Err(error @ BootError::Config { .. })) => Err(Unread::Malformed(error.to_string())),
            Ok(Err(error)) => Err(Unread::Failed(error.to_string())),
            Err(error) => Err(Unread::Failed(error.to_string())),
        }
    }

    /// Says in the log that access's files do not read.
    pub(super) fn say(&self, unread: &Unread) {
        let (Unread::Malformed(why) | Unread::Failed(why)) = unread;
        let log = Log::new(Level::Warn, "access.unreadable").with("error", why.clone());
        self.log.write(&log);
    }
}

/// Why access's files do not read.
pub(super) enum Unread {
    /// One does not parse, until it is changed.
    Malformed(String),
    /// The system did not read them, which may pass with no change of theirs.
    Failed(String),
}

/// One reading of access's files.
pub(super) struct Read {
    /// Every device's grant.
    pub grants: Vec<DeviceGrant>,
    /// When the grants change with no file changed: a device's last day over.
    pub ends: Option<Ends>,
}

impl AccessFollow {
    /// Access read again because the account's trust log changed (`crate::trust`) or the daemon
    /// changed the devices itself (`crate::devices`): every device's grant to the core, which
    /// closes every connection of a device no longer let in.
    pub(crate) async fn regrant(&self, mailbox: &crate::adapters::Mailbox) {
        if let Some(read) = self.read().await {
            let told = crate::shell::Mail::Input(localixd_core::Input::Grants(read.grants));
            drop(mailbox.send(told).await);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_replaced_by_a_rename_is_known_by_either_name() {
        let names = |list: &[&str]| {
            list.iter()
                .map(|name| (*name).to_owned())
                .collect::<Vec<_>>()
        };
        let renamed = names(&["access.toml.1a2b.tmp"]);
        assert!(names_any(Some(&renamed), &[ACCESS_FILE]));
        assert!(!names_any(
            Some(&names(&["daemon.db"])),
            &[ACCESS_FILE, DEVICES_FILE]
        ));
        assert!(names_any(None, &[DEVICES_FILE]));
    }
}
