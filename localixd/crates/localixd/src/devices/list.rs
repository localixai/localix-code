//! Every device of this machine: `local` first (this machine's user), then those `access.toml`
//! lists, then the account's trust log's that it does not (each with the account's default
//! profile, or none: no role here), each with its browser key's fingerprint, when it first paired
//! and when `access.log` last saw it connect (`lastSeen`, as far as the log still goes back); and
//! over the protocol its shell, folders, harnesses and whether it manages devices.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_config::access::{AccessConfig, Device};
use localixd_config::json::DevicesFile;
use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::devices::{DeviceRow, DevicesListResult, RowName};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::{Date, Timestamp};
use localixd_contracts::wire::{NonEmpty, Open, True};
use serde::Serialize;

use super::{DevicesError, grants, hex, profile_names, read_access, read_devices};
use crate::trust::AccountDevice;

/// One device as `localixd devices list` shows it: its row, and how many tokens it holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceLine {
    /// Its id.
    pub id: DeviceId,
    /// What it is called.
    pub name: String,
    /// Its profile; none for a device of the account this machine gave no role.
    pub profile: Option<String>,
    /// The last day it may connect.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires: Option<Date>,
    /// How many paired tokens name it.
    pub tokens: usize,
    /// A browser's key fingerprint.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// When its first token or key was paired.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created: Option<Timestamp>,
    /// Its last connection in `access.log`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_seen: Option<Timestamp>,
}

/// When each device first paired: its earliest token or key (ISO moments sort as text).
fn first_paired(file: &DevicesFile) -> BTreeMap<DeviceId, Timestamp> {
    let mut created: BTreeMap<DeviceId, Timestamp> = BTreeMap::new();
    let tokens = file
        .tokens
        .values()
        .map(|token| (&token.device, &token.created));
    let keys = file.keys.values().map(|key| (&key.device, &key.created));
    for (device, at) in tokens.chain(keys) {
        let earlier = created
            .get(device)
            .is_none_or(|first| at.as_str() < first.as_str());
        if earlier {
            created.insert(device.clone(), at.clone());
        }
    }
    created
}

/// When each device paired first and connected last.
struct Dates {
    created: BTreeMap<DeviceId, Timestamp>,
    seen: BTreeMap<String, Timestamp>,
}

/// One device as the files say it: its id, its line (one the account's default gives when the
/// file does not list it), and its name in the account's trust log.
struct Found<'a> {
    id: DeviceId,
    entry: Option<Device>,
    account: Option<&'a str>,
}

fn line(found: &Found<'_>, file: &DevicesFile, dates: &Dates) -> DeviceLine {
    let (id, entry) = (&found.id, found.entry.as_ref());
    let local = *id == DeviceId::local();
    let name = entry.and_then(|entry| entry.name.as_ref()).map_or_else(
        || match found.account {
            Some(name) => name.to_owned(),
            None if local => "This machine".to_owned(),
            None => id.to_string(),
        },
        |name| name.as_str().to_owned(),
    );
    DeviceLine {
        id: id.clone(),
        name,
        profile: match entry {
            Some(entry) => Some(entry.profile.as_str().to_owned()),
            None if local => Some("owner".to_owned()),
            None => None,
        },
        expires: entry.and_then(|entry| entry.expires.clone()),
        tokens: file
            .tokens
            .values()
            .filter(|token| &token.device == id)
            .count(),
        key: file
            .keys
            .values()
            .filter(|key| &key.device == id)
            .find_map(|key| hex::fingerprint(key.public.as_str())),
        created: dates.created.get(id).cloned(),
        last_seen: dates.seen.get(id.as_str()).cloned(),
    }
}

/// Every device: `local`, those the file lists, then the account's it does not.
fn found<'a>(config: &AccessConfig, account: &'a [AccountDevice]) -> Vec<Found<'a>> {
    let local = DeviceId::local();
    let name_of = |id: &DeviceId| {
        (account.iter())
            .find(|each| &each.device == id)
            .map(|each| each.name.as_str())
    };
    let mut found = Vec::with_capacity(config.devices.len() + account.len() + 1);
    found.push(Found {
        id: local.clone(),
        entry: config.devices.get(&local).cloned(),
        account: None,
    });
    for (id, entry) in config.devices.iter().filter(|(id, _)| **id != local) {
        found.push(Found {
            id: id.clone(),
            entry: Some(entry.clone()),
            account: name_of(id),
        });
    }
    for each in account
        .iter()
        .filter(|each| !config.devices.contains_key(&each.device))
    {
        found.push(Found {
            id: each.device.clone(),
            entry: config.account_entry(&each.name),
            account: Some(each.name.as_str()),
        });
    }
    found
}

fn lines_of(home: &Path, found: &[Found<'_>], file: &DevicesFile) -> Vec<DeviceLine> {
    let dates = Dates {
        created: first_paired(file),
        seen: crate::access_log::last_seen(home),
    };
    found.iter().map(|each| line(each, file, &dates)).collect()
}

/// Every device: `local` first, then those `access.toml` lists, in its order of ids.
///
/// # Errors
/// [`DevicesError`] when either file does not read.
pub fn device_lines(home: &Path) -> Result<Vec<DeviceLine>, DevicesError> {
    let (_, config) = read_access(home)?;
    let file = read_devices(home)?;
    let account = crate::trust::devices(home).unwrap_or_default();
    Ok(lines_of(home, &found(&config, &account), &file))
}

/// The devices as `_ai.localix/devices/list` answers them, with the profiles an invite may
/// name: what `localixd devices list` shows, less the token count, a browser's key as
/// `fingerprint`, with each device's shell, folders and harnesses as the file writes them and
/// whether it manages devices (B6).
///
/// # Errors
/// [`DevicesError`] when either file does not read, or a row's name or profile is not one the
/// wire takes.
pub fn list_devices(home: &Path) -> Result<DevicesListResult, DevicesError> {
    let (_, config) = read_access(home)?;
    let file = read_devices(home)?;
    let account = crate::trust::devices(home).unwrap_or_default();
    let found = found(&config, &account);
    let mut devices = Vec::with_capacity(found.len());
    for (line, each) in lines_of(home, &found, &file).into_iter().zip(&found) {
        let grant = grants::by_file(&config, &each.id, each.account);
        let shell = grant.as_ref().map_or(Decision::Deny, |grant| {
            grant.decisions.of(Capability::TerminalsShell)
        });
        let entry = each.entry.as_ref();
        devices.push(DeviceRow {
            id: line.id,
            name: RowName::try_from(line.name)?,
            profile: line.profile.map(NonEmpty::try_from).transpose()?,
            shell: Open::Known(shell),
            folders: entry
                .and_then(|entry| entry.folders.as_ref())
                .map(|folders| {
                    folders
                        .iter()
                        .map(|folder| folder.as_str().to_owned())
                        .collect()
                }),
            harnesses: entry.and_then(|entry| entry.harnesses.clone()),
            manages: grants::manages(grant.as_ref()).then_some(True),
            here: None,
            fingerprint: line.key,
            created: line.created,
            last_seen: line.last_seen,
            expires: line.expires,
        });
    }
    let mut profiles = Vec::new();
    for name in profile_names(&config) {
        profiles.push(NonEmpty::try_from(name)?);
    }
    Ok(DevicesListResult {
        devices,
        profiles,
        meta: None,
    })
}
