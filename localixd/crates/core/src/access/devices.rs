//! This machine's devices : `_ai.localix/devices/invite`, `list` and `revoke`, served by asking the
//! shell's keeper of `access.toml` and `devices.json` ([`DevicesAsk`]). The gate has already asked
//! `devices.manage` of an invite and a revoke (their rows); the rules past that are here: a device
//! that manages devices sees every row and any other its own alone, and a revoke is refused for a
//! device nobody lists, for `local`, and for the last `owner` (not counting `local`), so a browser
//! never locks every other one out of managing the machine.

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::devices::{
    DevicesInviteParams, DevicesInviteResult, DevicesRevokeParams, INVITE_PROFILE,
};
use localixd_contracts::ext::roles::DevicesSetParams;
use localixd_contracts::ids::DeviceId;
use serde_json::{Value, json};

use super::Access;

mod rows;

use crate::access::touches::{Touched, Touches};
use crate::io::{DevicesAnswer, DevicesAsk};
use crate::machine::{self, Caller};
use crate::route::{Family, Parsed, params};
use crate::world::Dest;
use crate::{Effect, Level, Log, World};
use rows::{revocable, seen_by};

/// A client's request of devices.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/devices/invite`.
    Invite(Box<DevicesInviteParams>),
    /// `_ai.localix/devices/list`.
    List,
    /// `_ai.localix/devices/revoke`.
    Revoke(DevicesRevokeParams),
    /// `_ai.localix/devices/set`.
    Set(Box<DevicesSetParams>),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        match method {
            "_ai.localix/devices/invite" => {
                Parsed::Mine(params(given).map(|invite| Self::Invite(Box::new(invite))))
            }
            "_ai.localix/devices/list" => Parsed::Mine(params::<Bare>(given).map(|_| Self::List)),
            "_ai.localix/devices/revoke" => Parsed::Mine(params(given).map(Self::Revoke)),
            "_ai.localix/devices/set" => {
                Parsed::Mine(params(given).map(|set| Self::Set(Box::new(set))))
            }
            _ => Parsed::Other(given),
        }
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Invite(_) => "_ai.localix/devices/invite",
            Self::List => "_ai.localix/devices/list",
            Self::Revoke(_) => "_ai.localix/devices/revoke",
            Self::Set(_) => "_ai.localix/devices/set",
        }
    }
}

/// Devices name nothing the gate reads: `devices.manage` is the device's, and which rows it
/// sees is decided here.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Invite(_) | Self::List | Self::Revoke(_) | Self::Set(_) => Touched::NOTHING,
        }
    }
}

/// What a devices call waits for from the keeper.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// The invite held, for the caller; the profile it names, for the log.
    Invited {
        /// The caller.
        from: Caller,
        /// The device that gave it.
        by: DeviceId,
        /// Its profile, [`INVITE_PROFILE`] when it names none.
        profile: String,
    },
    /// The list, for the caller.
    Listed {
        /// The caller.
        from: Caller,
    },
    /// The list a revoke is checked against.
    Checked {
        /// The caller.
        from: Caller,
        /// The device to revoke.
        device: DeviceId,
        /// The device that revokes it.
        by: DeviceId,
    },
    /// The revoke itself.
    Revoked {
        /// The caller.
        from: Caller,
        /// The device revoked.
        device: DeviceId,
        /// The device that revoked it.
        by: DeviceId,
    },
    /// A device's grant changed (`_ai.localix/devices/set`).
    Set {
        /// The caller.
        from: Caller,
        /// The device changed.
        device: DeviceId,
        /// The device that changed it.
        by: DeviceId,
    },
    /// A manager's "always" kept (`kept.rs`): no caller waits on it.
    Kept {
        /// The device asked about.
        device: DeviceId,
        /// What it may now do unasked.
        capability: Capability,
    },
}

impl Waiting {
    /// The client call that waits on the keeper; none for a manager's "always" kept.
    const fn caller(&self) -> Option<Caller> {
        match self {
            Self::Invited { from, .. }
            | Self::Listed { from }
            | Self::Checked { from, .. }
            | Self::Revoked { from, .. }
            | Self::Set { from, .. } => Some(*from),
            Self::Kept { .. } => None,
        }
    }
}

/// Why the last device but `local` that manages devices is not revoked or changed out of it from
/// a client: no browser locks every other one out of managing the machine.
pub(crate) const LAST_MANAGER: &str =
    "the last device that manages devices stays: let another manage them first";

/// `-32602` in the SDK's words (`Invalid params: …`).
pub(super) fn invalid(why: &str) -> Error {
    Error::new(-32602, format!("Invalid params: {why}")).data(json!({}))
}

/// `-32603` in the SDK's words (`Internal error: …`).
fn internal(why: &str) -> Error {
    Error::new(-32603, format!("Internal error: {why}")).data(json!({}))
}

/// Asks the keeper; its answer comes back as `Input::Devices`.
pub(super) fn ask(world: &mut World, call: DevicesAsk, waiting: Waiting) {
    let waiting = machine::Waiting::Access(super::Waiting::Devices(waiting));
    let asked = world.ask(waiting, Dest::Machine);
    world.out.push(Effect::Devices(asked, call));
}

/// Whether a connection's grant manages devices now, unasked.
pub(super) fn manages(world: &World, conn: crate::ConnId) -> bool {
    world
        .peers()
        .get(conn)
        .is_some_and(|peer| peer.grant().decisions.of(Capability::DevicesManage) == Decision::Allow)
}

impl Access {
    /// A devices call the gate let through: put to the keeper.
    pub(super) fn devices(world: &mut World, from: Caller, call: Call) {
        let Some(by) = world
            .peers()
            .get(from.conn)
            .map(|peer| peer.grant().device.clone())
        else {
            return;
        };
        match call {
            Call::Invite(invite) => {
                let profile = invite
                    .profile
                    .as_ref()
                    .map_or(INVITE_PROFILE, |profile| profile.as_str())
                    .to_owned();
                let waiting = Waiting::Invited {
                    from,
                    by: by.clone(),
                    profile,
                };
                ask(world, DevicesAsk::Invite { invite, by }, waiting);
            }
            Call::List => ask(world, DevicesAsk::List, Waiting::Listed { from }),
            Call::Revoke(revoke) => {
                let waiting = Waiting::Checked {
                    from,
                    device: revoke.device,
                    by,
                };
                ask(world, DevicesAsk::List, waiting);
            }
            Call::Set(set) if set.device == DeviceId::local() => {
                let error = invalid("local is this machine: narrow it with localixd devices on it");
                world.answer(from.conn, from.req, Err(error));
            }
            Call::Set(params) => {
                let device = params.device.clone();
                let waiting = Waiting::Set {
                    from,
                    device,
                    by: by.clone(),
                };
                ask(world, DevicesAsk::Set { params, by }, waiting);
            }
        }
    }

    /// The keeper's answer to what a devices call asked.
    pub(crate) fn devices_back(world: &mut World, waiting: Waiting, answer: DevicesAnswer) {
        let Some(from) = waiting.caller() else {
            return super::kept::kept(world, &waiting, &answer);
        };
        let result = match (waiting, answer) {
            (_, DevicesAnswer::Refused(why)) => Err(invalid(&why)),
            (_, DevicesAnswer::Unavailable(why)) => Err(internal(&why)),
            (Waiting::Invited { by, profile, .. }, DevicesAnswer::Invited(until)) => {
                world.log(
                    Log::new(Level::Info, "access.invited")
                        .with("device", &by)
                        .with("profile", profile),
                );
                world.serialized(&DevicesInviteResult { until, meta: None })
            }
            (Waiting::Listed { from }, DevicesAnswer::Listed(list)) => {
                let list = seen_by(world, from, *list);
                world.serialized(&list)
            }
            (Waiting::Checked { from, device, by }, DevicesAnswer::Listed(list)) => {
                match revocable(&list, &device) {
                    Ok(()) => {
                        let call = DevicesAsk::Revoke {
                            device: device.clone(),
                            by: by.clone(),
                        };
                        ask(world, call, Waiting::Revoked { from, device, by });
                        return;
                    }
                    Err(error) => Err(error),
                }
            }
            (Waiting::Set { device, by, .. }, DevicesAnswer::Set) => {
                world.log(
                    Log::new(Level::Info, "access.set")
                        .with("device", &device)
                        .with("by", &by),
                );
                Ok(json!({}))
            }
            (Waiting::Revoked { device, by, .. }, DevicesAnswer::Revoked) => {
                world.log(
                    Log::new(Level::Info, "access.revoked")
                        .with("device", &device)
                        .with("by", &by),
                );
                Ok(json!({}))
            }
            (
                Waiting::Invited { .. }
                | Waiting::Listed { .. }
                | Waiting::Checked { .. }
                | Waiting::Revoked { .. }
                | Waiting::Set { .. }
                | Waiting::Kept { .. },
                DevicesAnswer::Invited(_)
                | DevicesAnswer::Listed(_)
                | DevicesAnswer::Revoked
                | DevicesAnswer::Allowed
                | DevicesAnswer::Set,
            ) => Err(internal("the devices' keeper answered another call")),
        };
        world.answer(from.conn, from.req, result);
    }

    /// A devices call answered with anything but the keeper's answer (a bug of the shell's):
    /// failed, so nothing waits on it for ever.
    pub(super) fn devices_failed(world: &mut World, waiting: &Waiting) {
        world.log(Log::new(Level::Warn, "access.devices_unexpected"));
        if let Some(from) = waiting.caller() {
            let error = internal("the devices' keeper did not answer");
            world.answer(from.conn, from.req, Err(error));
        }
    }
}
