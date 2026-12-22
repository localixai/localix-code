//! What the devices family decides of the keeper's rows: which a caller sees (`here` on its own,
//! and no row with no role for a client of protocol 5, whose rows always had a profile), and
//! which device a client may not revoke or change out of managing devices.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::devices::DevicesListResult;
use localixd_contracts::ids::DeviceId;
use localixd_contracts::wire::True;
use serde_json::json;

use super::{LAST_MANAGER, manages};
use crate::World;
use crate::access::invalid;
use crate::machine::Caller;

/// The first protocol whose clients read a row with no role (`profile: null`).
const ROLES_PROTOCOL: u32 = 6;

/// The list as `from` may see it: every row to a device that manages devices, else its own; its
/// own marked `here`.
pub(super) fn seen_by(
    world: &World,
    from: Caller,
    mut list: DevicesListResult,
) -> DevicesListResult {
    let peer = world.peers().get(from.conn);
    let own = peer.map(|peer| peer.grant().device.clone());
    if peer.is_some_and(|peer| peer.protocol() < ROLES_PROTOCOL) {
        list.devices.retain(|row| row.profile.is_some());
    }
    if !manages(world, from.conn) {
        list.devices.retain(|row| Some(&row.id) == own.as_ref());
    }
    for row in &mut list.devices {
        row.here = (Some(&row.id) == own.as_ref()).then_some(True);
    }
    list
}

/// Whether `device` may be revoked by a browser: listed, not `local`, and not the last device
/// but `local` that manages devices (`manages` in its row).
pub(super) fn revocable(list: &DevicesListResult, device: &DeviceId) -> Result<(), Error> {
    let Some(row) = list.devices.iter().find(|row| &row.id == device) else {
        return Err(invalid(&format!("no device {device}"), json!({})));
    };
    let local = DeviceId::local();
    if device == &local {
        return Err(invalid(
            "local is this machine: it cannot be revoked",
            json!({}),
        ));
    }
    let managers = (list.devices.iter())
        .filter(|one| one.id != local && one.manages.is_some())
        .count();
    if row.manages.is_some() && managers <= 1 {
        return Err(invalid(LAST_MANAGER, json!({})));
    }
    Ok(())
}
