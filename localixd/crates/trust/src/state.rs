//! What a log says once its entries are applied in order: its devices and its enrolment keys.
//! [`State::apply`] is the one judge of an entry: the signature is checked against the state
//! before it, and a refused entry leaves the state as it was (`docs/trust.md`, "Rules").

use std::collections::{BTreeMap, BTreeSet};

use localixd_e2e::device::verify;

use crate::bytes::Text;
use crate::entry::{Body, EnrollKey, Entry, Malformed};
use crate::ids::{Hash, KeyId, LogId};
use crate::record::DeviceRecord;

/// The most devices a log holds at once.
pub const MAX_DEVICES: usize = 64;

/// The most unused enrolment keys a log holds at once.
pub const MAX_ENROLL_KEYS: usize = 16;

/// The most entries a log holds.
pub const MAX_ENTRIES: u64 = 4096;

/// A device of the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Device {
    /// Its record: keys, name, platform.
    pub record: DeviceRecord,
    /// The entry that added it.
    pub added_seq: u64,
    /// Who signed that entry: a device, or an enrolment key.
    pub added_by: KeyId,
}

/// An enrolment key of the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Enrolment {
    /// The key as its entry recorded it.
    pub key: EnrollKey,
    /// The entry that added it.
    pub added_seq: u64,
    /// The device that joined with it, once it has.
    pub consumed_by: Option<KeyId>,
}

/// A log's state after its last entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct State {
    log: LogId,
    seq: u64,
    head: Hash,
    devices: BTreeMap<KeyId, Device>,
    enrolments: BTreeMap<KeyId, Enrolment>,
    removed: BTreeSet<KeyId>,
}

/// Why an entry was not applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    /// The bytes are no entry.
    #[error("{0}")]
    Malformed(#[from] Malformed),
    /// The entry belongs to another log.
    #[error("another log's entry")]
    OtherLog,
    /// Not the next place, or a second genesis.
    #[error("not the next entry")]
    Seq,
    /// Its `prev` is not the head.
    #[error("not after the head")]
    Prev,
    /// The signer is no device of the log (or no usable enrolment key, for `add_device`).
    #[error("an unknown signer")]
    Signer,
    /// The signature does not hold.
    #[error("a bad signature")]
    Signature,
    /// A record's proof of possession does not hold, or a genesis is not signed by its device.
    #[error("a bad proof of possession")]
    Pop,
    /// The device is already in the log.
    #[error("already in the log")]
    Exists,
    /// No device or enrolment key has that id.
    #[error("no such device")]
    Unknown,
    /// The last device is never removed.
    #[error("the last device")]
    LastDevice,
    /// A bound of the log is reached: devices, enrolment keys or entries.
    #[error("the log is full")]
    Full,
}

impl State {
    /// The log's id.
    #[must_use]
    pub const fn log(&self) -> LogId {
        self.log
    }

    /// The last entry's place.
    #[must_use]
    pub const fn seq(&self) -> u64 {
        self.seq
    }

    /// The last entry's hash.
    #[must_use]
    pub const fn head(&self) -> Hash {
        self.head
    }

    /// The devices, by id.
    #[must_use]
    pub const fn devices(&self) -> &BTreeMap<KeyId, Device> {
        &self.devices
    }

    /// The enrolment keys, used or not, by id.
    #[must_use]
    pub const fn enrolments(&self) -> &BTreeMap<KeyId, Enrolment> {
        &self.enrolments
    }

    /// The ids of devices removed and not added again.
    #[must_use]
    pub const fn removed(&self) -> &BTreeSet<KeyId> {
        &self.removed
    }

    /// The device whose Noise key is `noise`.
    #[must_use]
    pub fn by_noise(&self, noise: &[u8; 32]) -> Option<&Device> {
        self.devices
            .values()
            .find(|device| &device.record.noise == noise)
    }

    /// The state after `entry`, which follows `state` (`None`: the log is empty).
    ///
    /// # Errors
    /// [`Refused`] when the entry breaks a rule; nothing changes then.
    pub fn apply(state: Option<&Self>, entry: &Entry) -> Result<Self, Refused> {
        let fields = entry.unsigned();
        let Some(state) = state else {
            return genesis(entry);
        };
        if fields.log != state.log {
            return Err(Refused::OtherLog);
        }
        if fields.seq != state.seq.saturating_add(1) {
            return Err(Refused::Seq);
        }
        if fields.seq > MAX_ENTRIES {
            return Err(Refused::Full);
        }
        if fields.prev != state.head {
            return Err(Refused::Prev);
        }
        let signer = state.signing_key(fields.signer, &fields.body)?;
        if !verify(&signer, entry.signed_part(), entry.signature()) {
            return Err(Refused::Signature);
        }
        let mut next = state.clone();
        next.seq = fields.seq;
        next.head = entry.hash();
        next.change(fields.signer, &fields.body)?;
        Ok(next)
    }

    /// The public key that may sign `body` under the id `signer`.
    fn signing_key(&self, signer: KeyId, body: &Body) -> Result<[u8; 32], Refused> {
        if let Some(device) = self.devices.get(&signer) {
            return Ok(device.record.sign);
        }
        match (body, self.enrolments.get(&signer)) {
            (Body::AddDevice(_), Some(enrolment)) if enrolment.consumed_by.is_none() => {
                Ok(enrolment.key.key)
            }
            _ => Err(Refused::Signer),
        }
    }

    /// Applies `body`, signed by `signer`, to this copy of the state.
    fn change(&mut self, signer: KeyId, body: &Body) -> Result<(), Refused> {
        match body {
            Body::Genesis(_) => Err(Refused::Seq),
            Body::AddDevice(record) => self.add(signer, record),
            Body::Remove(id) => self.remove(*id),
            Body::Rename(id, name) => self.rename(*id, name),
            Body::EnrollKey(key) => self.enroll(key),
        }
    }

    fn add(&mut self, signer: KeyId, record: &DeviceRecord) -> Result<(), Refused> {
        let id = record.id();
        if self.devices.contains_key(&id) {
            return Err(Refused::Exists);
        }
        if self.devices.len() >= MAX_DEVICES {
            return Err(Refused::Full);
        }
        if !record.pop_holds(&self.log) {
            return Err(Refused::Pop);
        }
        if let Some(enrolment) = self.enrolments.get_mut(&signer) {
            enrolment.consumed_by = Some(id);
        }
        self.removed.remove(&id);
        let device = Device {
            record: record.clone(),
            added_seq: self.seq,
            added_by: signer,
        };
        self.devices.insert(id, device);
        Ok(())
    }

    fn remove(&mut self, id: KeyId) -> Result<(), Refused> {
        if self.devices.contains_key(&id) {
            if self.devices.len() == 1 {
                return Err(Refused::LastDevice);
            }
            self.devices.remove(&id);
            self.removed.insert(id);
            return Ok(());
        }
        match self.enrolments.get(&id) {
            Some(enrolment) if enrolment.consumed_by.is_none() => {
                self.enrolments.remove(&id);
                Ok(())
            }
            Some(_) | None => Err(Refused::Unknown),
        }
    }

    fn rename(&mut self, id: KeyId, name: &Text) -> Result<(), Refused> {
        let device = self.devices.get_mut(&id).ok_or(Refused::Unknown)?;
        device.record.name = name.clone();
        Ok(())
    }

    fn enroll(&mut self, key: &EnrollKey) -> Result<(), Refused> {
        let id = KeyId::of(&key.key);
        if self.devices.contains_key(&id) || self.enrolments.contains_key(&id) {
            return Err(Refused::Exists);
        }
        let unused = self.enrolments.values().filter(|e| e.consumed_by.is_none());
        if unused.count() >= MAX_ENROLL_KEYS {
            return Err(Refused::Full);
        }
        let enrolment = Enrolment {
            key: key.clone(),
            added_seq: self.seq,
            consumed_by: None,
        };
        self.enrolments.insert(id, enrolment);
        Ok(())
    }
}

/// The state of a genesis: seq 1, no `prev`, its one device signing for itself.
fn genesis(entry: &Entry) -> Result<State, Refused> {
    let fields = entry.unsigned();
    let Body::Genesis(record) = &fields.body else {
        return Err(Refused::Seq);
    };
    if fields.seq != 1 {
        return Err(Refused::Seq);
    }
    if fields.prev != Hash::ZERO {
        return Err(Refused::Prev);
    }
    if fields.signer != record.id() || !record.pop_holds(&fields.log) {
        return Err(Refused::Pop);
    }
    if !verify(&record.sign, entry.signed_part(), entry.signature()) {
        return Err(Refused::Signature);
    }
    let device = Device {
        record: record.clone(),
        added_seq: 1,
        added_by: fields.signer,
    };
    Ok(State {
        log: fields.log,
        seq: 1,
        head: entry.hash(),
        devices: BTreeMap::from([(fields.signer, device)]),
        enrolments: BTreeMap::new(),
        removed: BTreeSet::new(),
    })
}
