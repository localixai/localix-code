//! What each device may do as the devices' rows and checks read it: its grant computed from
//! `access.toml` alone, folders as written (whether a device manages devices or gets a shell
//! does not depend on where its folders lead), and the devices that manage devices.

use std::collections::BTreeSet;

use localixd_config::access::{AccessConfig, Reals};
use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ids::DeviceId;

use crate::trust::AccountDevice;

/// What `device` may do today by the file: `local`'s and `browser`'s own rules, a device of the
/// account's trust log (named `account` there) by its line or the account's default, any other
/// by its line. None for one let in nowhere.
pub(super) fn by_file(
    config: &AccessConfig,
    device: &DeviceId,
    account: Option<&str>,
) -> Option<DeviceGrant> {
    let day = crate::access::today()?;
    let reals = Reals {
        paths: crate::platform::paths(),
        real: &|folder: &str| folder.to_owned(),
    };
    if *device == DeviceId::local() {
        return config.local_grant(&day, reals);
    }
    if *device == DeviceId::browser() {
        return config.browser_grant(&day, reals, crate::access::BROWSER_CHATS);
    }
    match account {
        Some(name) => config.account_grant(device, name, &day, reals),
        None => config.grant_for(device, &day, reals),
    }
}

/// Whether a grant allows managing devices, unasked.
pub(super) fn manages(grant: Option<&DeviceGrant>) -> bool {
    grant.is_some_and(|grant| grant.decisions.of(Capability::DevicesManage) == Decision::Allow)
}

/// Whether `device` is let in today and not denied managing devices: one asked for it each time
/// may have had this change allowed by another manager.
pub(super) fn may_manage(
    config: &AccessConfig,
    account: &[AccountDevice],
    device: &DeviceId,
) -> bool {
    let named = account.iter().find(|each| &each.device == device);
    by_file(config, device, named.map(|each| each.name.as_str()))
        .is_some_and(|grant| grant.decisions.of(Capability::DevicesManage) != Decision::Deny)
}

/// Every device but `local` and `browser` that manages devices by the file: those it lists and
/// the account's that it does not.
pub(super) fn managers(config: &AccessConfig, account: &[AccountDevice]) -> BTreeSet<DeviceId> {
    let name_of = |id: &DeviceId| {
        (account.iter())
            .find(|each| &each.device == id)
            .map(|each| each.name.as_str())
    };
    let listed = config.devices.keys().cloned();
    let unlisted = (account.iter()).map(|each| each.device.clone());
    listed
        .chain(unlisted)
        .filter(|id| *id != DeviceId::local() && *id != DeviceId::browser())
        .filter(|id| manages(by_file(config, id, name_of(id)).as_ref()))
        .collect()
}
