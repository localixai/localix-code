//! `apply(state, E)`: the one rule by which an entry joins an account's trust log, the same on the
//! relay and on every device. Every check runs before anything changes, so a refused entry leaves
//! the state as it was; the signature is checked with a key the state holds before the entry.
//! An enrollment key's `expires_at` is not checked here: the time is not the log's, and the relay
//! judges it when it takes the entry (the `Change` says which key signed).

use super::entry::{Body, DeviceEntry, EnrollKey, Entry, KeyId, Unsigned};
use super::state::{DEVICES_MOST, DeviceRecord, KeyRecord, LOG_MOST, LogState, OPEN_KEYS_MOST};
use super::{LogRefusal, text::LogText};
use crate::Crypto;

/// What an accepted entry changed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Change {
    /// The log began with this device.
    Genesis(KeyId),
    /// A device joined; `key_expires` is the `expires_at` of the enrollment key that signed, when
    /// one did.
    Added {
        /// The new device.
        device: KeyId,
        /// When the signing enrollment key expires, if an enrollment key signed.
        key_expires: Option<u64>,
    },
    /// A device left the log: every socket of it is closed.
    RemovedDevice(KeyId),
    /// An open enrollment key was taken out.
    RemovedKey(KeyId),
    /// A device was renamed.
    Renamed(KeyId),
    /// An enrollment key was added.
    KeyAdded(KeyId),
}

impl LogState {
    /// Takes `entry` into the log, or says why not and changes nothing.
    ///
    /// # Errors
    /// The `LogRefusal` of the first rule the entry breaks.
    pub fn apply(&mut self, entry: &Entry, crypto: &dyn Crypto) -> Result<Change, LogRefusal> {
        let unsigned = entry.unsigned();
        self.check_place(unsigned)?;
        let (signer_key, by_key) = self.signer(unsigned, crypto)?;
        if !crypto.verify(&signer_key, entry.signed_part(), entry.signature()) {
            return Err(LogRefusal::BadSignature);
        }
        let change = self.check_body(unsigned, by_key, crypto)?;
        self.commit(unsigned, crypto);
        self.seq = unsigned.seq;
        self.head = entry.hash(crypto);
        Ok(change)
    }

    /// Whether the entry is the next of this log.
    fn check_place(&self, unsigned: &Unsigned) -> Result<(), LogRefusal> {
        let genesis = matches!(unsigned.body, Body::Genesis(_));
        let Some(log_id) = self.log_id else {
            if unsigned.seq != 1 || unsigned.prev != [0; 32] {
                return Err(LogRefusal::NotNext);
            }
            return if genesis {
                Ok(())
            } else {
                Err(LogRefusal::NoGenesis)
            };
        };
        if unsigned.log_id != log_id {
            Err(LogRefusal::OtherLog)
        } else if unsigned.seq != self.seq.saturating_add(1) || unsigned.prev != self.head {
            Err(LogRefusal::NotNext)
        } else if genesis {
            Err(LogRefusal::GenesisExists)
        } else if unsigned.seq > LOG_MOST {
            Err(LogRefusal::Full)
        } else {
            Ok(())
        }
    }

    /// The key that must have signed, and whether it is an enrollment key (its `expires_at`).
    fn signer(
        &self,
        unsigned: &Unsigned,
        crypto: &dyn Crypto,
    ) -> Result<([u8; 32], Option<u64>), LogRefusal> {
        if let Body::Genesis(device) = &unsigned.body {
            let own = KeyId::of_key(crypto, &device.sign_pub) == unsigned.signer;
            return if own {
                Ok((device.sign_pub, None))
            } else {
                Err(LogRefusal::UnknownSigner)
            };
        }
        if let Some(device) = self.devices.get(&unsigned.signer) {
            return Ok((device.sign_pub, None));
        }
        let Body::AddDevice(_) = unsigned.body else {
            return Err(LogRefusal::UnknownSigner);
        };
        match self.keys.get(&unsigned.signer) {
            Some(key) if key.consumed_by.is_some() => Err(LogRefusal::KeyConsumed),
            Some(key) => Ok((key.key_pub, Some(key.expires_at))),
            None => Err(LogRefusal::UnknownSigner),
        }
    }

    /// The rules of the entry's kind, against the state before it.
    fn check_body(
        &self,
        unsigned: &Unsigned,
        key_expires: Option<u64>,
        crypto: &dyn Crypto,
    ) -> Result<Change, LogRefusal> {
        match &unsigned.body {
            Body::Genesis(device) => {
                check_pop(device, &unsigned.log_id, crypto)?;
                Ok(Change::Genesis(unsigned.signer))
            }
            Body::AddDevice(device) => {
                let id = self.check_new_device(device, crypto)?;
                check_pop(device, &unsigned.log_id, crypto)?;
                Ok(Change::Added {
                    device: id,
                    key_expires,
                })
            }
            Body::Remove(target) => self.check_remove(target),
            Body::Rename(target, _) => self
                .devices
                .contains_key(target)
                .then_some(Change::Renamed(*target))
                .ok_or(LogRefusal::UnknownTarget),
            Body::EnrollKey(key) => self.check_new_key(key, crypto),
        }
    }

    fn check_new_device(
        &self,
        device: &DeviceEntry,
        crypto: &dyn Crypto,
    ) -> Result<KeyId, LogRefusal> {
        let id = KeyId::of_key(crypto, &device.sign_pub);
        if self.holds(&id) {
            Err(LogRefusal::IdTaken)
        } else if self.devices.len() >= DEVICES_MOST {
            Err(LogRefusal::TooManyDevices)
        } else {
            Ok(id)
        }
    }

    fn check_remove(&self, target: &KeyId) -> Result<Change, LogRefusal> {
        if self.devices.contains_key(target) {
            return if self.devices.len() > 1 {
                Ok(Change::RemovedDevice(*target))
            } else {
                Err(LogRefusal::LastDevice)
            };
        }
        self.open_key(target)
            .map(|_open| Change::RemovedKey(*target))
            .ok_or(LogRefusal::UnknownTarget)
    }

    fn check_new_key(&self, key: &EnrollKey, crypto: &dyn Crypto) -> Result<Change, LogRefusal> {
        let id = KeyId::of_key(crypto, &key.key_pub);
        if self.holds(&id) {
            Err(LogRefusal::IdTaken)
        } else if self.open_keys() >= OPEN_KEYS_MOST {
            Err(LogRefusal::TooManyKeys)
        } else {
            Ok(Change::KeyAdded(id))
        }
    }

    /// Writes a checked entry into the state; nothing here can fail.
    fn commit(&mut self, unsigned: &Unsigned, crypto: &dyn Crypto) {
        match &unsigned.body {
            Body::Genesis(device) => {
                self.log_id = Some(unsigned.log_id);
                let id = KeyId::of_key(crypto, &device.sign_pub);
                self.devices.insert(id, record(device, unsigned));
            }
            Body::AddDevice(device) => {
                let id = KeyId::of_key(crypto, &device.sign_pub);
                if let Some(key) = self.keys.get_mut(&unsigned.signer) {
                    key.consumed_by = Some(id);
                }
                self.devices.insert(id, record(device, unsigned));
            }
            Body::Remove(target) => {
                self.devices.remove(target);
                self.keys.remove(target);
            }
            Body::Rename(target, name) => self.rename(target, name),
            Body::EnrollKey(key) => {
                let id = KeyId::of_key(crypto, &key.key_pub);
                self.keys.insert(id, key_record(key));
            }
        }
    }

    fn rename(&mut self, target: &KeyId, name: &LogText) {
        if let Some(device) = self.devices.get_mut(target) {
            device.name = name.clone();
        }
    }
}

/// Whether the device's `pop` is its own key's signature in this log.
fn check_pop(
    device: &DeviceEntry,
    log_id: &[u8; 16],
    crypto: &dyn Crypto,
) -> Result<(), LogRefusal> {
    let message = device.signed_by_pop(log_id);
    if crypto.verify(&device.sign_pub, &message, &device.pop) {
        Ok(())
    } else {
        Err(LogRefusal::BadPop)
    }
}

fn record(device: &DeviceEntry, unsigned: &Unsigned) -> DeviceRecord {
    DeviceRecord {
        sign_pub: device.sign_pub,
        noise_pub: device.noise_pub,
        name: device.name.clone(),
        platform: device.platform.clone(),
        added_seq: unsigned.seq,
        added_by: unsigned.signer,
    }
}

fn key_record(key: &EnrollKey) -> KeyRecord {
    KeyRecord {
        key_pub: key.key_pub,
        expires_at: key.expires_at,
        label: key.label.clone(),
        consumed_by: None,
    }
}

#[cfg(test)]
#[path = "apply_tests.rs"]
mod tests;
