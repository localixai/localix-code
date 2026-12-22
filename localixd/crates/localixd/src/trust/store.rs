//! The account's trust log as this machine keeps it: `trust/log.json` in the daemon's folder, 0600
//! in a 0700 folder (S4), written whole by a rename. It holds the account it was read for, every
//! entry as the relay served it (base64url), a problem the person must settle (a conflict, a
//! split), whether the machine joins by an enrolment key alone, and the devices the entries name with their Noise keys, so access reads who may connect
//! without replaying the log (`crate::devices::read_view`). The keeper replays and checks every
//! entry when it starts; nothing else writes the file.
//!
//! Blocking: callers use `spawn_blocking`.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use localixd_contracts::ids::DeviceId;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use localixd_os::{Native, PrivateFiles as _};
use localixd_trust::{Body, Entry, KeyId, Log, hex};
use serde::{Deserialize, Serialize};

/// The folder the log is kept in, in the daemon's folder.
pub const TRUST_FOLDER: &str = "trust";
/// The file, in [`TRUST_FOLDER`].
pub const LOG_FILE: &str = "log.json";

/// What the file holds.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Kept {
    /// The account (its subject) the log is of.
    pub account: String,
    /// The log, every entry checked.
    pub log: Log,
    /// What the person must settle.
    pub problem: Option<Problem>,
    /// Whether this machine, in no log yet or signed out, was given an enrolment key: it asks to
    /// join no log on its own then, whichever account it signs in to, until a person has it ask
    /// with no key (`login`, `devices join`) or starts it over.
    pub by_key: bool,
}

impl Kept {
    /// Whether the log neither grows nor is read any more: a conflict with the relay's alone. A
    /// split is one device's word, with nothing signed behind it, and stops no removal: each
    /// entry read under it still follows this history and is signed by a device of it.
    pub(super) fn stopped(&self) -> bool {
        (self.problem.as_ref()).is_some_and(|problem| problem.kind == ProblemKind::Conflict)
    }
}

/// What the person must settle, said until they start the log over (`devices trust-reset`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Problem {
    /// Which.
    pub kind: ProblemKind,
    /// What happened, in words.
    pub words: String,
}

/// The two problems a log can have.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ProblemKind {
    /// The relay served something that does not continue this log: it is read no more.
    Conflict,
    /// Another device of the account says a log this one's history does not hold: its stream is
    /// refused, and the relay's log is read on.
    Split,
}

/// A device of the log, as access reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountDevice {
    /// Its device id, 32 hex characters.
    pub device: DeviceId,
    /// Its Noise key.
    pub noise: [u8; 32],
    /// Its name in the log.
    pub name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct File {
    account: String,
    entries: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    problem: Option<Problem>,
    /// Written only when it is so: a localixd before this reads a file without it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    by_key: Option<bool>,
    #[serde(default)]
    devices: Vec<FileDevice>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileDevice {
    device: String,
    noise: String,
    name: String,
}

fn path(home: &Path) -> PathBuf {
    home.join(TRUST_FOLDER).join(LOG_FILE)
}

fn read_file(home: &Path) -> Result<Option<File>, String> {
    let at = path(home);
    match std::fs::read(&at) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|error| format!("{}: {error}", at.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{}: {error}", at.display())),
    }
}

/// The file's entries, each read alone.
fn entries(file: &File) -> Result<Vec<Entry>, String> {
    (file.entries.iter())
        .map(|text| {
            let bytes = decode_url(text).map_err(|error| error.to_string())?;
            Entry::parse(&bytes).map_err(|error| error.to_string())
        })
        .collect()
}

/// The log kept here, replayed and checked; nothing when there is none.
///
/// # Errors
/// The file does not read, or holds an entry that does not follow: the keeper starts over then.
pub(crate) fn read(home: &Path) -> Result<Option<Kept>, String> {
    let Some(file) = read_file(home)? else {
        return Ok(None);
    };
    let log = Log::of(entries(&file)?).map_err(|conflict| conflict.to_string())?;
    Ok(Some(Kept {
        account: file.account,
        log,
        problem: file.problem,
        by_key: file.by_key == Some(true),
    }))
}

/// Writes `kept` whole, with the devices its log names while `own`, this machine, is one of
/// them: a machine outside the log lets no device of it in.
///
/// # Errors
/// What the system said.
pub(crate) fn write(home: &Path, kept: &Kept, own: &KeyId) -> Result<(), String> {
    let folder = home.join(TRUST_FOLDER);
    Native::private_folders(&folder).map_err(|error| format!("{}: {error}", folder.display()))?;
    let devices = (kept.log.state().iter())
        .filter(|state| state.devices().contains_key(own))
        .flat_map(|state| state.devices().values())
        .map(|device| FileDevice {
            device: hex(device.record.id().as_bytes()),
            noise: encode_url(&device.record.noise),
            name: device.record.name.as_str().to_owned(),
        })
        .collect();
    let file = File {
        account: kept.account.clone(),
        entries: kept
            .log
            .entries()
            .iter()
            .map(|e| encode_url(e.bytes()))
            .collect(),
        problem: kept.problem.clone(),
        by_key: kept.by_key.then_some(true),
        devices,
    };
    let text = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
    let at = path(home);
    localixd_fs::builds::replace_private(&at, &text)
        .map_err(|error| format!("{}: {error}", at.display()))
}

/// Forgets the log kept here (`localixd devices trust-reset`).
///
/// # Errors
/// What the system said.
pub(crate) fn forget(home: &Path) -> Result<(), String> {
    let at = path(home);
    match std::fs::remove_file(&at) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("{}: {error}", at.display())),
    }
}

/// The devices of the log kept here that may connect to this machine, as access reads them:
/// every one but this machine's own, which never connects to itself (`local` stands for the
/// person at it); none without a log.
///
/// # Errors
/// The file does not read.
pub fn devices(home: &Path) -> Result<Vec<AccountDevice>, String> {
    read_file(home)?.map_or_else(|| Ok(Vec::new()), |file| named(home, file.devices))
}

/// The file read once for both of what access asks of it: [`devices`], and those the log removed
/// and did not add again, let in nowhere whatever `access.toml` still says of them (S1). A log
/// with an entry that does not read names nobody removed.
pub(crate) fn known(home: &Path) -> (Result<Vec<AccountDevice>, String>, Vec<DeviceId>) {
    match read_file(home) {
        Ok(Some(file)) => {
            let removed = entries(&file).map_or_else(|_unread| Vec::new(), |all| removed(&all));
            (named(home, file.devices), removed)
        }
        Ok(None) => (Ok(Vec::new()), Vec::new()),
        Err(why) => (Err(why), Vec::new()),
    }
}

/// The devices `entries` removed and did not add again: [`State::removed`] for entries the keeper
/// checked, read here with no signature checked and no state made, as each new connection asks.
///
/// [`State::removed`]: localixd_trust::State::removed
fn removed(entries: &[Entry]) -> Vec<DeviceId> {
    let (mut held, mut removed) = (BTreeSet::new(), BTreeSet::new());
    for entry in entries {
        match &entry.unsigned().body {
            Body::Genesis(record) | Body::AddDevice(record) => {
                held.insert(record.id());
                removed.remove(&record.id());
            }
            // An unused enrolment key is taken out by its id too, and is no device.
            Body::Remove(id) => {
                if held.remove(id) {
                    removed.insert(*id);
                }
            }
            Body::Rename(..) | Body::EnrollKey(_) => {}
        }
    }
    (removed.iter())
        .filter_map(|id| DeviceId::try_from(id.to_string()).ok())
        .collect()
}

/// The devices the file names, less this machine's own.
fn named(home: &Path, devices: Vec<FileDevice>) -> Result<Vec<AccountDevice>, String> {
    let own = (crate::identity::read_device(home).ok().flatten()).map(|key| key.id());
    (devices.into_iter())
        .filter(|each| own.as_ref() != Some(&each.device))
        .map(|each| {
            let noise = decode_url(&each.noise).map_err(|error| error.to_string())?;
            Ok(AccountDevice {
                device: DeviceId::try_from(each.device).map_err(|error| error.to_string())?,
                noise: noise
                    .try_into()
                    .map_err(|_short| "a Noise key is 32 bytes".to_owned())?,
                name: each.name,
            })
        })
        .collect()
}
