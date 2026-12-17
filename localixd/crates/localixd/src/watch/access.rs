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

use crate::access::ACCESS_FILE;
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
    /// Every device's grant when access's files changed and read; `None` when they did not change or do not read.
    pub(super) async fn changed(&self, names: Option<&[String]>) -> Option<Vec<DeviceGrant>> {
        if !names_any(names, &[ACCESS_FILE, DEVICES_FILE]) {
            return None;
        }
        let (home, env) = (self.home.clone(), self.env.clone());
        let read =
            tokio::task::spawn_blocking(move || crate::devices::read_view(&home, &env)).await;
        let said = match read {
            Ok(Ok(view)) => return Some(view.told(self.serve)),
            Ok(Err(error)) => error.to_string(),
            Err(error) => error.to_string(),
        };
        let log = Log::new(Level::Warn, "access.unreadable").with("error", said);
        self.log.write(&log);
        None
    }
}

impl AccessFollow {
    /// Access read again because the account's trust log changed (`crate::trust`): every device's
    /// grant to the core, which closes every connection of a
    /// device no longer let in.
    pub(crate) async fn regrant(&self, mailbox: &crate::adapters::Mailbox) {
        if let Some(grants) = self.changed(None).await {
            let told = crate::shell::Mail::Input(localixd_core::Input::Grants(grants));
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
