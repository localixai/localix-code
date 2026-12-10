//! The daemon's own folder followed: a change to `access.toml` or `devices.json` is read again,
//! told to the link's keeper first (so a stream whose handshake ends after it is decided by it) and
//! then, as every device's grant, to the core. A file is replaced by a
//! rename from `<name>.<random>.tmp`, so either name may be told: names are matched by their start.
//! No names at all means anything may have changed.

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_contracts::access::DeviceGrant;
use localixd_core::{Level, Log};

use crate::access::ACCESS_FILE;
use crate::devices::DEVICES_FILE;
use crate::link::LinkHandle;
use crate::log::Logger;

/// The daemon's folder followed: where it is, the environment it is read with (`HOME` for `~`),
/// where a file that does not read is said, and the link's keeper when `serve` runs one.
#[derive(Debug, Clone)]
pub struct AccessFollow {
    /// The daemon's folder.
    pub home: PathBuf,
    /// The daemon's environment.
    pub env: BTreeMap<String, String>,
    /// The log.
    pub log: Logger,
    /// The link's keeper (`serve` only).
    pub link: Option<LinkHandle>,
    /// `serve`: a `local` not let in any more has its listeners' connections closed; stdio's
    /// `local` (`acp --embedded`) stays, every call refused.
    pub serve: bool,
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
    /// Tells the keeper what changed among the link's files, and gives every device's grant when
    /// access's files changed and read; `None` when they did not change or do not read.
    pub(super) async fn changed(&self, names: Option<&[String]>) -> Option<Vec<DeviceGrant>> {
        if !names_any(names, &[ACCESS_FILE, DEVICES_FILE]) {
            return None;
        }
        let (home, env) = (self.home.clone(), self.env.clone());
        let read =
            tokio::task::spawn_blocking(move || crate::devices::read_view(&home, &env)).await;
        let said = match read {
            Ok(Ok(view)) => {
                let mut grants = view.grants.clone();
                if self.serve && !view.local_admitted {
                    let local = localixd_contracts::ids::DeviceId::local();
                    grants.retain(|grant| grant.device != local);
                }
                if let Some(link) = &self.link {
                    link.view(view).await;
                }
                return Some(grants);
            }
            Ok(Err(error)) => error.to_string(),
            Err(error) => error.to_string(),
        };
        let log = Log::new(Level::Warn, "access.unreadable").with("error", said);
        self.log.write(&log);
        None
    }
}

impl AccessFollow {
    /// Access read again because the account's trust log changed (`crate::trust`): the link's
    /// keeper told, then every device's grant to the core, which closes every connection of a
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
