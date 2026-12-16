//! A device's role given over the protocol (`docs/devices.md`, "Roles"): `_ai.localix/devices/set`
//! ([`set_role`]), the role written when a device joins the account's trust log here
//! ([`grant_joined`]), and the one migration that keeps what the account's devices had before
//! a device of the account had no role unless given one ([`migrate_roles`]). Each edits
//! `access.toml` through `AccessConfig::edit`, the person's comments kept.

use std::path::Path;

use localixd_config::access::{AccessProfile, Device, DeviceName, Folder};
use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::roles::{DevicesSetParams, Narrowed, RoleGrant};
use localixd_contracts::ids::DeviceId;

use super::edit::change_access;
use super::{DevicesError, check_profile, grants, write};
use crate::trust::AccountDevice;

/// The file in the daemon's folder whose presence says the migration ran (A3).
pub const ROLES_MIGRATED: &str = "access.roles-migrated";

/// Why the last device but `local` that manages devices is not changed out of it.
const LAST_MANAGER: &str =
    "the last device that manages devices stays: let another manage them first";

fn refused(why: impl Into<String>) -> DevicesError {
    DevicesError::Refused(why.into())
}

/// A folder as a client gives it: absolute, or under the person's home with `~`.
fn folders(given: &[String]) -> Result<Vec<Folder>, DevicesError> {
    let paths = crate::access::paths();
    given
        .iter()
        .map(|folder| {
            let home = folder == "~" || folder.starts_with("~/") || folder.starts_with("~\\");
            if !home && !paths.is_absolute(folder) {
                return Err(refused(format!(
                    "{folder}: a folder is absolute, or under ~"
                )));
            }
            Folder::try_from(folder.clone()).map_err(|error| refused(error.to_string()))
        })
        .collect()
}

/// A device given `viewer` only views: its shell is denied, a remembered allow forgotten.
pub(super) fn viewer_opens_no_shell(entry: &mut Device) {
    if entry.profile.as_str() == "viewer" {
        rule_shell(entry, Decision::Deny);
    }
}

/// Puts `terminals.shell` on the list `shell` names and off the other two.
fn rule_shell(entry: &mut Device, shell: Decision) {
    for (decision, held) in [
        (Decision::Allow, &mut entry.allow),
        (Decision::Ask, &mut entry.ask),
        (Decision::Deny, &mut entry.deny),
    ] {
        let mut next: Vec<Capability> = (held.take().unwrap_or_default().into_iter())
            .filter(|each| *each != Capability::TerminalsShell)
            .collect();
        if decision == shell {
            next.push(Capability::TerminalsShell);
        }
        *held = (!next.is_empty()).then_some(next);
    }
}

/// `_ai.localix/devices/set` made by `by`: one device's role, shell, folders, harnesses and name
/// in `access.toml` (B7). A device of the account with no role, or a revoked one, takes a profile
/// before anything else. Refused: `local` (its own machine changes it), a device no file knows,
/// a profile `access.toml` cannot grant, the last device but `local` that manages devices
/// changed out of it, and `by` changing itself out of it without `self`.
///
/// # Errors
/// [`DevicesError::Refused`] as above, writing nothing; the files' errors.
pub fn set_role(home: &Path, params: &DevicesSetParams, by: &DeviceId) -> Result<(), DevicesError> {
    let id = &params.device;
    if *id == DeviceId::local() {
        return Err(refused(
            "local is this machine: change it with localixd devices on it",
        ));
    }
    // The ask is there for a second party's yes: a device never allows its own shell.
    if id == by && params.shell == Some(Decision::Allow) {
        return Err(refused(
            "a device does not allow its own shell: another device that manages devices does",
        ));
    }
    let account = crate::trust::devices(home).map_err(refused)?;
    let in_log = account.iter().find(|each| &each.device == id);
    change_access(home, |config| {
        let before = grants::managers(config, &account);
        let roleless = || refused(format!("{id} has no role here: give it a profile first"));
        let mut entry = match (config.devices.get(id), in_log) {
            (Some(entry), _) => entry.clone(),
            (None, Some(each)) => config.account_entry(&each.name).unwrap_or(Device {
                name: DeviceName::try_from(each.name.clone()).ok(),
                profile: AccessProfile::revoked(),
                allow: None,
                ask: None,
                deny: None,
                folders: None,
                harnesses: None,
                expires: None,
            }),
            (None, None) => return Err(refused(format!("no device {id}"))),
        };
        if let Some(profile) = &params.profile {
            check_profile(config, profile.as_str())?;
            entry.profile = AccessProfile::try_from(profile.as_str().to_owned())
                .map_err(|error| refused(error.to_string()))?;
        } else if entry.profile.is_revoked() {
            return Err(roleless());
        }
        if let Some(name) = &params.name {
            let name = DeviceName::try_from(name.as_str().to_owned());
            entry.name = Some(name.map_err(|error| refused(error.to_string()))?);
        }
        match &params.folders {
            None => {}
            Some(Narrowed::Every) => entry.folders = None,
            Some(Narrowed::Only(given)) => entry.folders = Some(folders(given)?),
        }
        match &params.harnesses {
            None => {}
            Some(Narrowed::Every) => entry.harnesses = None,
            Some(Narrowed::Only(given)) => entry.harnesses = Some(given.clone()),
        }
        if let Some(shell) = params.shell {
            rule_shell(&mut entry, shell);
        }
        viewer_opens_no_shell(&mut entry);
        config.devices.insert(id.clone(), entry);
        let after = grants::managers(config, &account);
        if !before.is_empty() && after.is_empty() {
            return Err(refused(LAST_MANAGER));
        }
        if before.contains(by) && !after.contains(by) && params.own.is_none() {
            return Err(refused(
                "this changes your own device out of managing devices: send self: true to mean it",
            ));
        }
        Ok(())
    })
}

/// The role a device that just joined the account's trust log here was given at approval
/// (`_ai.localix/trust/approve`'s `grant`, B5): its line, named as the log names it.
///
/// # Errors
/// [`DevicesError::Refused`] for a profile `access.toml` cannot grant or a folder or name it does
/// not take, writing nothing; the files' errors.
pub fn grant_joined(
    home: &Path,
    device: &DeviceId,
    name: &str,
    grant: &RoleGrant,
) -> Result<(), DevicesError> {
    change_access(home, |config| {
        check_profile(config, grant.profile.as_str())?;
        let mut entry = Device {
            name: DeviceName::try_from(name.to_owned()).ok(),
            profile: AccessProfile::try_from(grant.profile.as_str().to_owned())
                .map_err(|error| refused(error.to_string()))?,
            allow: None,
            ask: None,
            deny: None,
            folders: grant.folders.as_deref().map(folders).transpose()?,
            harnesses: grant.harnesses.clone(),
            expires: None,
        };
        viewer_opens_no_shell(&mut entry);
        config.devices.insert(device.clone(), entry);
        Ok(())
    })
}

/// The one migration of this version (A3), at the first start: every device of the account's
/// trust log that `access.toml` does not list and `access.log` saw connect, while no
/// `[defaults] account_profile` was set, had the owner's grant then; it keeps it as a line of
/// its own. [`ROLES_MIGRATED`] is written after, so it never runs again; a trust log that does
/// not read leaves it to the next start. How many lines it wrote.
///
/// # Errors
/// The files' errors, and a trust log that does not read.
pub fn migrate_roles(home: &Path) -> Result<usize, DevicesError> {
    if home.join(ROLES_MIGRATED).exists() {
        return Ok(0);
    }
    let account = crate::trust::devices(home).map_err(refused)?;
    let seen = crate::access_log::last_seen(home);
    let mut written = 0;
    change_access(home, |config| {
        if config
            .defaults
            .as_ref()
            .is_some_and(|defaults| defaults.account_profile.is_some())
        {
            return Ok(());
        }
        let kept: Vec<&AccountDevice> = (account.iter())
            .filter(|each| !config.devices.contains_key(&each.device))
            .filter(|each| seen.contains_key(each.device.as_str()))
            .collect();
        for each in kept {
            let owner = AccessProfile::try_from("owner".to_owned())
                .map_err(|error| refused(error.to_string()))?;
            let entry = Device {
                name: DeviceName::try_from(each.name.clone()).ok(),
                profile: owner,
                allow: None,
                ask: None,
                deny: None,
                folders: None,
                harnesses: None,
                expires: None,
            };
            config.devices.insert(each.device.clone(), entry);
            written += 1;
        }
        Ok(())
    })?;
    write(home, ROLES_MIGRATED, "")?;
    Ok(written)
}

/// [`migrate_roles`] as a start runs it: what it kept, or why it could not run (it runs again at
/// the next start), said in the log.
pub fn migrate_at_start(home: &Path, log: crate::log::Logger) {
    use localixd_core::{Level, Log};
    match migrate_roles(home) {
        Ok(0) => {}
        Ok(kept) => {
            log.write(&Log::new(Level::Warn, "access.roles_migrated").with("devices", kept));
        }
        Err(error) => log.write(
            &Log::new(Level::Warn, "access.roles_not_migrated").with("error", error.to_string()),
        ),
    }
}
