//! A browser made a device, and a device taken away. `access.toml` is changed through
//! `AccessConfig::edit`, so the person's comments and layout stay; both files are written private
//! and whole.

use std::path::Path;

use localixd_config::access::{AccessConfig, AccessProfile, Device, DeviceName};
use localixd_config::json::{BrowserName, KeyEntry, PublicKeyHex, Sha256Hex};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::link_e2e::browser_device_id;
use localixd_contracts::time::Timestamp;

use super::edit::write_access;
use super::lock::Changing;
use super::{
    DevicesError, check_profile, encode_hex, hex, now, read_access, read_devices, refused,
    write_devices,
};

/// Makes a paired browser a device: `web-<8 hex of its key's SHA-256>` (one more character on a
/// clash), its entry in `access.toml` with the invite's profile, then its key in
/// `devices.json`, the step that lets it in. A key already paired keeps its device and grant.
///
/// # Errors
/// [`DevicesError::Refused`] for a profile `access.toml` cannot grant, a name the files do not
/// take or a key the account let in, which counts only where the account vouches for it
/// (`docs/trust.md`, "By account"); the files' errors when they do not read or write.
pub fn add_browser(
    home: &Path,
    public_key: &[u8; 32],
    name: &str,
    profile: &str,
) -> Result<DeviceId, DevicesError> {
    let created = now()?;
    add_browser_at(&Changing::begin(home)?, public_key, name, profile, created)
}

/// [`add_browser`] at the moment `created`, in a change under way.
pub(super) fn add_browser_at(
    files: &Changing<'_>,
    public_key: &[u8; 32],
    name: &str,
    profile: &str,
    created: Timestamp,
) -> Result<DeviceId, DevicesError> {
    let hash = hex::key_hash(public_key);
    let file = read_devices(files.home())?;
    let held = file.keys.iter().find(|(at, _)| at.as_str() == hash);
    if held.is_some_and(|(_, entry)| super::by_account::is_by_account(&entry.device)) {
        return Err(refused(
            "this key is a device of the account: pair with a new one",
        ));
    }
    add_key_at(
        files,
        (public_key, name, profile),
        created,
        browser_device_id,
    )
}

/// A key made a device: its id `id_of` the key's hash and a length (one more character on a
/// clash), its entry with `profile`, then its key in `devices.json`. A key already held keeps its
/// device and grant.
pub(super) fn add_key_at(
    files: &Changing<'_>,
    (public_key, name, profile): (&[u8; 32], &str, &str),
    created: Timestamp,
    id_of: fn(&str, usize) -> String,
) -> Result<DeviceId, DevicesError> {
    let home = files.home();
    let hash = hex::key_hash(public_key);
    let mut file = read_devices(home)?;
    if let Some(held) = file.keys.iter().find(|(at, _)| at.as_str() == hash) {
        return Ok(held.1.device.clone());
    }
    let (text, mut config) = read_access(home)?;
    check_profile(&config, profile)?;
    let id = free_id(&config, &hash, id_of)?;
    let entry = Device::of(
        Some(DeviceName::try_from(name.to_owned()).map_err(refused)?),
        AccessProfile::try_from(profile.to_owned()).map_err(refused)?,
    );
    config.devices.insert(id.clone(), entry);
    write_access(files, &text, config)?;
    let key = KeyEntry {
        device: id.clone(),
        public: PublicKeyHex::try_from(encode_hex(public_key)).map_err(refused)?,
        name: BrowserName::try_from(name.to_owned()).map_err(refused)?,
        created,
    };
    let hash = Sha256Hex::try_from(hash).map_err(refused)?;
    file.keys.insert(hash, key);
    write_devices(files, &file)?;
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
    Err(refused("every id of this key is taken in access.toml"))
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
        return Err(refused(
            "local is this machine; narrow it with devices set or deny, it cannot go",
        ));
    }
    let files = Changing::begin(home)?;
    let mut file = read_devices(home)?;
    let (text, mut config) = read_access(home)?;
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
            return Err(refused(format!(
                "the account's trust log does not read, so {id} cannot be kept out: {why}"
            )));
        }
        Err(_unread) => None,
    };
    if tokens + keys == 0 && listed.is_none() && account.is_none() {
        return Err(refused(format!("no device {id}")));
    }
    // A device a machine let in by account would be let in again at its next connection with no
    // key held: its key stays, under a revoked entry, so it is refused as revoked (S1).
    let by_account = super::by_account::is_by_account(id);
    let named = account
        .map(|each| each.name)
        .or_else(|| by_account.then(|| super::by_account::NAME.to_owned()));
    let kept = named.map(|name| {
        let name = (listed.and_then(|entry| entry.name.clone()))
            .or_else(|| DeviceName::try_from(name).ok());
        Device::of(name, AccessProfile::revoked())
    });
    file.tokens.retain(|_, each| &each.device != id);
    if !by_account {
        file.keys.retain(|_, each| &each.device != id);
    }
    write_devices(&files, &file)?;
    if listed.is_some() || kept.is_some() {
        match kept {
            Some(entry) => config.devices.insert(id.clone(), entry),
            None => config.devices.remove(id),
        };
        write_access(&files, &text, config)?;
    }
    Ok(tokens + keys)
}
