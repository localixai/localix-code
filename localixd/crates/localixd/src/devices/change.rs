//! A browser made a device, and a device taken away. `access.toml` is changed through
//! `AccessConfig::edit`, so the person's comments and layout stay; both files are written private
//! and whole.

use std::path::Path;

use localixd_config::access::{AccessConfig, AccessProfile, Device, DeviceName};
use localixd_config::json::{BrowserName, KeyEntry, PublicKeyHex, Sha256Hex};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::link_e2e::browser_device_id;
use localixd_contracts::time::Timestamp;

use super::{
    DevicesError, check_profile, hex, now, read_access, read_devices, write, write_devices,
};
use crate::access::ACCESS_FILE;

/// A text the files do not take, said as the caller's mistake.
fn refused(error: &impl std::fmt::Display) -> DevicesError {
    DevicesError::Refused(error.to_string())
}

/// Makes a paired browser a device: `web-<8 hex of its key's SHA-256>` (one more character on a
/// clash), its entry in `access.toml` with the invite's profile, then its key in
/// `devices.json`, the step that lets it in. A key already held keeps its device and grant.
///
/// # Errors
/// [`DevicesError::Refused`] for a profile `access.toml` cannot grant or a name the files do not
/// take; the files' errors when they do not read or write.
pub fn add_browser(
    home: &Path,
    public_key: &[u8; 32],
    name: &str,
    profile: &str,
) -> Result<DeviceId, DevicesError> {
    let created =
        now().ok_or_else(|| DevicesError::Refused("the clock is past 9999".to_owned()))?;
    add_browser_at(home, public_key, name, profile, created)
}

/// [`add_browser`] at the moment `created`.
pub(super) fn add_browser_at(
    home: &Path,
    public_key: &[u8; 32],
    name: &str,
    profile: &str,
    created: Timestamp,
) -> Result<DeviceId, DevicesError> {
    add_key_at(
        home,
        (public_key, name, profile),
        created,
        browser_device_id,
    )
}

/// A key made a device: its id `id_of` the key's hash and a length (one more character on a
/// clash), its entry with `profile`, then its key in `devices.json`. A key already held keeps its
/// device and grant.
pub(super) fn add_key_at(
    home: &Path,
    (public_key, name, profile): (&[u8; 32], &str, &str),
    created: Timestamp,
    id_of: fn(&str, usize) -> String,
) -> Result<DeviceId, DevicesError> {
    let hash = hex::key_hash(public_key);
    let mut file = read_devices(home)?;
    if let Some(held) = file.keys.iter().find(|(at, _)| at.as_str() == hash) {
        return Ok(held.1.device.clone());
    }
    let (text, config) = read_access(home)?;
    check_profile(&config, profile)?;
    let id = free_id(&config, &hash, id_of)?;
    let entry = Device {
        name: Some(DeviceName::try_from(name.to_owned()).map_err(|error| refused(&error))?),
        profile: AccessProfile::try_from(profile.to_owned()).map_err(|error| refused(&error))?,
        allow: None,
        ask: None,
        deny: None,
        folders: None,
        harnesses: None,
        expires: None,
    };
    let edited = edit(home, &text, |config| {
        config.devices.insert(id.clone(), entry);
    })?;
    write(home, ACCESS_FILE, &edited)?;
    let key = KeyEntry {
        device: id.clone(),
        public: PublicKeyHex::try_from(hex::encode(public_key)).map_err(|error| refused(&error))?,
        name: BrowserName::try_from(name.to_owned()).map_err(|error| refused(&error))?,
        created,
    };
    let hash = Sha256Hex::try_from(hash).map_err(|error| refused(&error))?;
    file.keys.insert(hash, key);
    write_devices(home, &file)?;
    Ok(id)
}

/// The first id `id_of` makes, from 8 characters of the key's hash on, that `access.toml` does
/// not list.
fn free_id(
    config: &AccessConfig,
    hash: &str,
    id_of: fn(&str, usize) -> String,
) -> Result<DeviceId, DevicesError> {
    for length in 8..=hash.len() {
        let id = DeviceId::try_from(id_of(hash, length))?;
        if !config.devices.contains_key(&id) {
            return Ok(id);
        }
    }
    Err(DevicesError::Refused(
        "every id of this key is taken in access.toml".to_owned(),
    ))
}

/// `access.toml`'s text after `change`, its comments kept.
fn edit(
    home: &Path,
    text: &str,
    change: impl FnOnce(&mut AccessConfig),
) -> Result<String, DevicesError> {
    AccessConfig::edit(text, change)
        .map(|edited| edited.text)
        .map_err(|source| DevicesError::Config {
            path: home.join(ACCESS_FILE),
            source: Box::new(source),
        })
}

/// Revokes a device: every token and browser key of it goes, then its entry; how many tokens
/// and keys went. A running daemon closes its connections; a browser revoked so must pair again
/// with a new invite. A device of the account's trust log holds no token or key here, and
/// unlisted it would get what the account's devices get, so its entry stays as a revoked one
/// (`profile = "revoked"`, its name kept, nothing else): it gets nothing on this machine until
/// its owner gives it a profile again (`devices set --profile`, `devices allow`, S1). `local`
/// cannot go.
///
/// # Errors
/// [`DevicesError::Refused`] for `local`, a device no file knows, and one with nothing paired
/// while the trust log does not read; the files' errors when they do not read or write.
pub fn revoke_device(home: &Path, id: &DeviceId) -> Result<usize, DevicesError> {
    if *id == DeviceId::local() {
        return Err(DevicesError::Refused(
            "local is this machine; narrow it with devices set or deny, it cannot go".to_owned(),
        ));
    }
    let mut file = read_devices(home)?;
    let (text, config) = read_access(home)?;
    let tokens = file
        .tokens
        .values()
        .filter(|each| &each.device == id)
        .count();
    let keys = file.keys.values().filter(|each| &each.device == id).count();
    let listed = config.devices.get(id);
    let account = match crate::trust::devices(home) {
        Ok(devices) => devices.into_iter().find(|each| &each.device == id),
        Err(why) if tokens + keys == 0 => {
            return Err(DevicesError::Refused(format!(
                "the account's trust log does not read, so {id} cannot be kept out: {why}"
            )));
        }
        Err(_unread) => None,
    };
    if tokens + keys == 0 && listed.is_none() && account.is_none() {
        return Err(DevicesError::Refused(format!("no device {id}")));
    }
    // A device a machine let in by account would be let in again at its next connection with no
    // key held: its key stays, under a revoked entry, so it is refused as revoked (S1).
    let by_account = super::by_account::is_by_account(id);
    let named = account
        .map(|each| each.name)
        .or_else(|| by_account.then(|| super::by_account::NAME.to_owned()));
    let kept = named.map(|name| Device {
        name: (listed.and_then(|entry| entry.name.clone()))
            .or_else(|| DeviceName::try_from(name).ok()),
        profile: AccessProfile::revoked(),
        allow: None,
        ask: None,
        deny: None,
        folders: None,
        harnesses: None,
        expires: None,
    });
    file.tokens.retain(|_, each| &each.device != id);
    if !by_account {
        file.keys.retain(|_, each| &each.device != id);
    }
    write_devices(home, &file)?;
    if listed.is_some() || kept.is_some() {
        let edited = edit(home, &text, |config| match kept {
            Some(entry) => {
                config.devices.insert(id.clone(), entry);
            }
            None => {
                config.devices.remove(id);
            }
        })?;
        write(home, ACCESS_FILE, &edited)?;
    }
    Ok(tokens + keys)
}
