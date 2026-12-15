//! What an account's trust log says after its last entry: the log's id, its `seq` and `head`, its
//! devices and its enrollment keys. A state is only ever made by `LogState::empty` and grown by
//! `apply` (`apply.rs`), so any state is what some sequence of accepted entries makes.

use super::entry::KeyId;
use super::text::LogText;
use crate::DeviceId;
use alloc::collections::BTreeMap;

/// The most entries a log holds.
pub const LOG_MOST: u64 = 4096;
/// The most devices a log holds at once.
pub const DEVICES_MOST: usize = 64;
/// The most enrollment keys a log holds open (not yet used) at once.
pub const OPEN_KEYS_MOST: usize = 16;

/// A device of the log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceRecord {
    /// Its Ed25519 public key.
    pub sign_pub: [u8; 32],
    /// Its X25519 (Noise) public key.
    pub noise_pub: [u8; 32],
    /// Its name.
    pub name: LogText,
    /// Its platform.
    pub platform: LogText,
    /// The entry that added it.
    pub added_seq: u64,
    /// The key that signed that entry: itself for the genesis, a device or an enrollment key.
    pub added_by: KeyId,
}

/// An enrollment key of the log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyRecord {
    /// Its Ed25519 public key.
    pub key_pub: [u8; 32],
    /// When it stops being taken, in Unix seconds.
    pub expires_at: u64,
    /// What the person called it.
    pub label: LogText,
    /// The device it added, once it has: a key adds one device, ever.
    pub consumed_by: Option<KeyId>,
}

/// The state of one account's trust log.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LogState {
    pub(super) log_id: Option<[u8; 16]>,
    pub(super) seq: u64,
    pub(super) head: [u8; 32],
    pub(super) devices: BTreeMap<KeyId, DeviceRecord>,
    pub(super) keys: BTreeMap<KeyId, KeyRecord>,
}

impl LogState {
    /// The state of an account with no log.
    #[must_use]
    pub fn empty() -> Self {
        Self::default()
    }

    /// The log's id, once it has a genesis.
    #[must_use]
    pub const fn log_id(&self) -> Option<&[u8; 16]> {
        self.log_id.as_ref()
    }

    /// The `seq` of its last entry; 0 with no log.
    #[must_use]
    pub const fn seq(&self) -> u64 {
        self.seq
    }

    /// The hash of its last entry; zeros with no log.
    #[must_use]
    pub const fn head(&self) -> &[u8; 32] {
        &self.head
    }

    /// Its devices, by id.
    #[must_use]
    pub const fn devices(&self) -> &BTreeMap<KeyId, DeviceRecord> {
        &self.devices
    }

    /// Its enrollment keys, open and used, by id.
    #[must_use]
    pub const fn keys(&self) -> &BTreeMap<KeyId, KeyRecord> {
        &self.keys
    }

    /// Whether `device` is a device of the log: trusted, admitted to the account's machines.
    #[must_use]
    pub fn trusts(&self, device: &DeviceId) -> bool {
        self.devices.contains_key(&KeyId::of_device(device))
    }

    /// The enrollment key by `id` that may still sign, if there is one.
    pub(super) fn open_key(&self, id: &KeyId) -> Option<&KeyRecord> {
        self.keys.get(id).filter(|key| key.consumed_by.is_none())
    }

    /// How many enrollment keys are open.
    pub(super) fn open_keys(&self) -> usize {
        self.keys
            .values()
            .filter(|key| key.consumed_by.is_none())
            .count()
    }

    /// Whether `id` names a device or an enrollment key of the log.
    pub(super) fn holds(&self, id: &KeyId) -> bool {
        self.devices.contains_key(id) || self.keys.contains_key(id)
    }
}

#[cfg(test)]
#[path = "state_tests.rs"]
mod tests;
