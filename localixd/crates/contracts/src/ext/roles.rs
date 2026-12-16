//! A device's role on this machine, given by a manager over the protocol: at the account's trust
//! log's approval (`_ai.localix/trust/approve`'s `grant`) or later (`_ai.localix/devices/set`),
//! and the word managers hear that the devices changed (`_ai.localix/devices/changed`). A device
//! of the account that has no role here connects and may do nothing that needs a capability.

use serde::{Deserialize, Serialize};

use crate::access::Decision;
use crate::ids::{DeviceId, HarnessId, ProfileName};
use crate::wire::{Meta, True, present};

use super::devices::DeviceName;

/// A role given to a device on this machine: a profile, narrowed to folders and harnesses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct RoleGrant {
    /// A profile `access.toml` can grant: a built-in one (`work`, `owner`, …) or the person's.
    pub profile: ProfileName,
    /// The folders it counts in; absent: every folder.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub folders: Option<Vec<String>>,
    /// The harnesses it counts for; absent: every harness.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub harnesses: Option<Vec<HarnessId>>,
}

/// `_ai.localix/devices/set`'s params: what changes of one device's grant on this machine; what
/// is absent stays. Never `local`; never the last device but `local` that manages devices out
/// of it; the caller's own device out of `devices.manage` only with `self`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct DevicesSetParams {
    /// The device.
    pub device: DeviceId,
    /// Its profile: gives a device with no role, or a revoked one, its role.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub profile: Option<ProfileName>,
    /// Whether its asks for the person's shell are asked, allowed or refused.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub shell: Option<Decision>,
    /// The folders its role counts in.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub folders: Option<Vec<String>>,
    /// The harnesses its role counts for.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub harnesses: Option<Vec<HarnessId>>,
    /// What to call it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub name: Option<DeviceName>,
    /// The caller knows it changes its own device out of `devices.manage`.
    #[serde(
        rename = "self",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub own: Option<True>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/devices/changed`: this machine's devices or their grants changed; a manager reads
/// `_ai.localix/devices/list` again.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct DevicesChanged {
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(RoleGrant, DevicesSetParams, DevicesChanged,);
