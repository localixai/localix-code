//! A manager's "always" kept: the capability an ask was answered "always" for goes to the
//! shell's keeper, for the device's allow list in `access.toml` (`DevicesAsk::Allow`), so the
//! device is not asked again on its next connection either. The connection that asked has it at
//! once (`Access::allowed`); the file's watch brings the new grant to every other. What the keeper
//! said is logged: no client call waits on it.

use localixd_contracts::access::Capability;
use localixd_contracts::ids::DeviceId;

use super::devices::{Waiting, ask};
use crate::World;
use crate::effect::{Level, Log};
use crate::io::{DevicesAnswer, DevicesAsk};

/// Puts `capability` to the keeper for `device`'s allow list.
pub(super) fn keep(world: &mut World, device: DeviceId, capability: Capability) {
    let call = DevicesAsk::Allow {
        device: device.clone(),
        capability,
    };
    ask(world, call, Waiting::Kept { device, capability });
}

/// The keeper's word on a kept "always", logged.
pub(super) fn kept(world: &mut World, waiting: &Waiting, answer: &DevicesAnswer) {
    let Waiting::Kept { device, capability } = waiting else {
        return;
    };
    let log = match answer {
        DevicesAnswer::Allowed => Log::new(Level::Info, "access.kept"),
        DevicesAnswer::Refused(why) | DevicesAnswer::Unavailable(why) => {
            Log::new(Level::Warn, "access.keep_failed").with("error", why.as_str())
        }
        DevicesAnswer::Invited(_)
        | DevicesAnswer::Listed(_)
        | DevicesAnswer::Revoked
        | DevicesAnswer::Set => Log::new(Level::Warn, "access.devices_unexpected"),
    };
    world.log(
        log.with("device", device)
            .with("capability", capability.as_str()),
    );
}
