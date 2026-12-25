//! A program paired with a token, and a device changed: `access.toml` edited through
//! `AccessConfig::edit`, its comments kept, then the token's hash in `devices.json`. A running
//! daemon sees each change by its watch.

use std::path::Path;

use localixd_config::access::{AccessConfig, AccessProfile, Device, DeviceName, Folder};
use localixd_config::daemon::DaemonSettings;
use localixd_config::json::{Sha256Hex, TokenEntry};
use localixd_contracts::access::Capability;
use localixd_contracts::ids::{DeviceId, HarnessId};
use localixd_contracts::time::Date;
use sha2::{Digest as _, Sha256};

use super::lift::{OnRevoked, lifted};
use super::lock::Changing;
use super::{
    DevicesError, base64url, check_profile, encode_hex, now, read_access, read_devices, read_text,
    refused, write, write_devices,
};
use crate::access::ACCESS_FILE;
use crate::devices_command::{Changes, Expiry};

/// The profile a program is paired with when neither `--profile` nor
/// `defaults.pairing_profile` names one.
const DEFAULT_PAIRING_PROFILE: &str = "chat";

/// A program paired: its id, profile, its token (shown once, kept only as its hash) and the
/// address it connects to when `daemon.toml` sets a TCP port.
#[derive(Debug)]
pub struct Added {
    /// The device.
    pub id: DeviceId,
    /// Its profile.
    pub profile: String,
    /// The token, `lxd_` and 32 random bytes in URL-safe base64.
    pub token: String,
    /// `ws://<host>:<port>/acp`, when the daemon listens on a port.
    pub address: Option<String>,
}

/// A paired device's token: `lxd_` (a prefix secret scanners find in a leaked paste) and 32
/// random bytes.
fn new_token() -> Result<String, DevicesError> {
    let mut bytes = [0_u8; 32];
    localixd_e2e::random(&mut bytes).map_err(refused)?;
    Ok(format!("lxd_{}", base64url(&bytes)))
}

/// A device id from its name: lowercase words joined by dashes, at most 56 characters, made
/// unique among the file's devices; never `local` nor `browser`, which name who comes through the
/// socket.
fn id_for(name: &str, config: &AccessConfig) -> Result<DeviceId, DevicesError> {
    let mut base = String::with_capacity(name.len());
    for ch in name.to_lowercase().chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            base.push(ch);
        } else if !base.ends_with('-') {
            base.push('-');
        }
    }
    let mut base: String = base.trim_matches('-').chars().take(56).collect();
    if base.is_empty() {
        "device".clone_into(&mut base);
    }
    let taken = |id: &str| {
        DeviceId::try_from(id.to_owned()).is_ok_and(|id| config.devices.contains_key(&id))
    };
    let reserved = [DeviceId::local(), DeviceId::browser()];
    let mut id = if reserved.iter().any(|each| each.as_str() == base) {
        format!("{base}-2")
    } else {
        base.clone()
    };
    let mut n = 2_u32;
    while taken(&id) {
        id = format!("{base}-{n}");
        n = n.saturating_add(1);
    }
    DeviceId::try_from(id).map_err(refused)
}

/// A folder as `access.toml` keeps it: `~` and `~/…` as written, anything else absolute (a
/// relative one from where the command runs).
fn folder_of(folder: &str) -> Result<Folder, DevicesError> {
    let paths = crate::platform::paths();
    let home = folder == "~" || folder.starts_with("~/") || folder.starts_with("~\\");
    let kept = if home || paths.is_absolute(folder) {
        folder.to_owned()
    } else {
        let here = std::env::current_dir().map_err(refused)?;
        let joined = here.join(folder).to_string_lossy().into_owned();
        paths.normal(&joined).unwrap_or(joined)
    };
    Folder::try_from(kept).map_err(refused)
}

/// Puts `changes` on `entry`, each value checked as `access.toml` takes it.
fn apply(entry: &mut Device, changes: &Changes) -> Result<(), DevicesError> {
    if let Some(name) = &changes.name {
        entry.name = Some(DeviceName::try_from(name.clone()).map_err(refused)?);
    }
    if let Some(profile) = &changes.profile {
        entry.profile = AccessProfile::try_from(profile.clone()).map_err(refused)?;
        super::roles::viewer_opens_no_shell(entry);
    }
    if let Some(folders) = &changes.folders {
        entry.folders = Some(
            folders
                .iter()
                .map(|folder| folder_of(folder))
                .collect::<Result<_, _>>()?,
        );
    }
    if let Some(harnesses) = &changes.harnesses {
        let ids = harnesses
            .iter()
            .map(|id| HarnessId::try_from(id.clone()).map_err(refused))
            .collect::<Result<_, _>>()?;
        entry.harnesses = Some(ids);
    }
    match &changes.expires {
        None => {}
        Some(Expiry::Never) => entry.expires = None,
        Some(Expiry::On(day)) => {
            entry.expires = Some(Date::try_from(day.clone()).map_err(refused)?);
        }
    }
    Ok(())
}

/// `access.toml` after `change`, which may refuse, written back with its comments kept: a whole
/// change of its own.
pub(super) fn change_access(
    home: &Path,
    change: impl FnOnce(&mut AccessConfig) -> Result<(), DevicesError>,
) -> Result<(), DevicesError> {
    edit_access(&Changing::begin(home)?, change)
}

/// [`change_access`] as a step of the change `files`.
pub(super) fn edit_access(
    files: &Changing<'_>,
    change: impl FnOnce(&mut AccessConfig) -> Result<(), DevicesError>,
) -> Result<(), DevicesError> {
    let (text, mut config) = read_access(files.home())?;
    change(&mut config)?;
    write_access(files, &text, config)
}

/// Writes what `config` says over `access.toml`, whose text is `text`, its comments kept.
pub(super) fn write_access(
    files: &Changing<'_>,
    text: &str,
    config: AccessConfig,
) -> Result<(), DevicesError> {
    let edited = AccessConfig::edit(text, |meant| *meant = config).map_err(|source| {
        DevicesError::Config {
            path: files.home().join(ACCESS_FILE),
            source: Box::new(source),
        }
    })?;
    write(files, ACCESS_FILE, &edited.text)
}

/// Pairs a program: its entry in `access.toml`, then its token's hash in `devices.json`.
///
/// # Errors
/// [`DevicesError::Refused`] for a profile `access.toml` cannot grant or a value it does not
/// take; the files' errors when they do not read or write.
pub fn add_device(home: &Path, name: &str, changes: &Changes) -> Result<Added, DevicesError> {
    let files = Changing::begin(home)?;
    let mut made = None;
    edit_access(&files, |config| {
        let profile = changes
            .profile
            .clone()
            .or_else(|| {
                let defaults = config.defaults.as_ref()?;
                Some(defaults.pairing_profile.as_ref()?.to_string())
            })
            .unwrap_or_else(|| DEFAULT_PAIRING_PROFILE.to_owned());
        check_profile(config, &profile)?;
        let id = id_for(name, config)?;
        let mut entry = Device::of(
            None,
            AccessProfile::try_from(profile.clone()).map_err(refused)?,
        );
        let named = Changes {
            name: Some(name.to_owned()),
            profile: Some(profile.clone()),
            ..changes.clone()
        };
        apply(&mut entry, &named)?;
        config.devices.insert(id.clone(), entry);
        made = Some((id, profile));
        Ok(())
    })?;
    let (id, profile) = made.ok_or_else(|| refused("access.toml was not changed"))?;
    let token = new_token()?;
    let mut file = read_devices(home)?;
    let created = now()?;
    let hash = encode_hex(&Sha256::digest(token.as_bytes()));
    let hash = Sha256Hex::try_from(hash).map_err(refused)?;
    let entry = TokenEntry {
        device: id.clone(),
        created,
    };
    file.tokens.insert(hash, entry);
    write_devices(&files, &file)?;
    let settings = home.join("daemon.toml");
    let settings =
        DaemonSettings::parse(&read_text(&settings)?).map_err(|source| DevicesError::Config {
            path: settings,
            source: Box::new(source),
        })?;
    let address = settings.listen.tcp.map(|tcp| format!("ws://{tcp}/acp"));
    Ok(Added {
        id,
        profile,
        token,
        address,
    })
}

/// Changes one device's entry. One unlisted starts from what it may do unlisted, so a change
/// lists it without taking that away: `local`, the owner's profile and a shell
/// (`DeviceGrant::local`); a device of the account's trust log, the account's devices' profile
/// (`AccessConfig::account_entry`), named as the log names it. A revoked one lifted starts from
/// the same, keeping its own lines ([`lifted`]).
pub(super) fn change_device(
    files: &Changing<'_>,
    id: &str,
    on_revoked: OnRevoked,
    change: impl FnOnce(&mut Device) -> Result<(), DevicesError>,
) -> Result<(), DevicesError> {
    let unknown = || refused(format!("no device {id}; localixd devices list shows them"));
    let device = DeviceId::try_from(id.to_owned()).map_err(|_unlike| unknown())?;
    edit_access(files, |config| {
        let in_log = (crate::trust::devices(files.home())
            .unwrap_or_default()
            .into_iter())
        .find(|each| each.device == device);
        let listed = config.devices.contains_key(&device);
        let mut entry = match config.devices.get(&device) {
            Some(entry) if entry.profile.is_revoked() && on_revoked == OnRevoked::Lifted => {
                let unlisted = (in_log.as_ref()).and_then(|each| config.account_entry(&each.name));
                lifted(entry, unlisted)
            }
            Some(entry) => entry.clone(),
            None if device == DeviceId::local() => Device {
                allow: Some(vec![Capability::TerminalsShell]),
                ..Device::of(
                    None,
                    AccessProfile::try_from("owner".to_owned()).map_err(refused)?,
                )
            },
            // A device of the account with no role here starts with none: only a profile gives it
            // one, and nothing else is written for it (B7).
            None => (in_log.as_ref())
                .map(|each| config.account_start(&each.name))
                .ok_or_else(unknown)?,
        };
        change(&mut entry)?;
        match (entry.profile.is_revoked(), on_revoked) {
            (false, _) => check_profile(config, entry.profile.as_str())?,
            (true, _) if !listed => {
                return Err(refused(format!(
                    "{id} has no role here: give it one first, localixd devices set {id} \
                     --profile <name>"
                )));
            }
            (true, OnRevoked::Stays) => {}
            (true, OnRevoked::Lifted) => {
                return Err(refused(format!(
                    "revoked is no profile: localixd devices revoke {id} revokes a device, \
                     devices set {id} --profile <name> gives it one"
                )));
            }
        }
        config.devices.insert(device, entry);
        Ok(())
    })
}

/// `devices set`: a device's name, profile, folders, harnesses or expiry. A profile given to a
/// revoked device lets it in again.
///
/// # Errors
/// [`DevicesError::Refused`] for a device neither listed nor `local`, a profile nobody knows or a
/// value `access.toml` does not take; the files' errors.
pub fn set_device(home: &Path, id: &str, changes: &Changes) -> Result<(), DevicesError> {
    let on_revoked = if changes.profile.is_some() {
        OnRevoked::Lifted
    } else {
        OnRevoked::Stays
    };
    let files = Changing::begin(home)?;
    change_device(&files, id, on_revoked, |entry| apply(entry, changes))
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_lxd_and_32_bytes_in_base64url() {
        assert_eq!(new_token().unwrap().len(), 4 + 43);
    }

    #[test]
    fn an_id_is_made_of_the_name_and_kept_unique() {
        let config = AccessConfig::parse(
            "[devices.my-ci-box]\nprofile = \"chat\"\n[devices.local-2]\nprofile = \"chat\"\n",
        )
        .unwrap();
        assert_eq!(
            id_for("My CI box", &config).unwrap().as_str(),
            "my-ci-box-2"
        );
        assert_eq!(id_for("  --  ", &config).unwrap().as_str(), "device");
        assert_eq!(id_for("Local", &config).unwrap().as_str(), "local-3");
    }

    /// "the ids of this machine and of its browser are the socket's: no program is named so"
    #[test]
    fn a_programs_id_is_never_local_nor_browser() {
        let none = AccessConfig::default();
        assert_eq!(id_for("Browser", &none).unwrap().as_str(), "browser-2");
        assert_eq!(id_for("local", &none).unwrap().as_str(), "local-2");
    }
}
