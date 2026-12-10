//! The contract's fixed keys and the chains built of them (`docs/trust.md`, "Vectors"), shared by
//! the tests.

#![allow(dead_code, reason = "each test file uses its own part")]

use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_trust::{
    Body, DeviceRecord, EnrollKey, Entry, KeyId, Limit, Log, LogId, Text, Unsigned,
};

/// The vectors' log id, `0x0a` sixteen times.
pub(crate) const LOG: LogId = LogId::from_bytes([0x0a; 16]);

/// A device of the vectors: its signing key, its Noise key, its name and platform.
pub(crate) struct Fixed {
    pub(crate) key: DeviceKey,
    pub(crate) noise: [u8; 32],
    pub(crate) name: Text,
    pub(crate) platform: Text,
}

impl Fixed {
    pub(crate) fn record(&self, log: &LogId) -> DeviceRecord {
        DeviceRecord::signed(
            &self.key,
            log,
            self.noise,
            self.name.clone(),
            self.platform.clone(),
        )
    }

    pub(crate) fn id(&self) -> KeyId {
        KeyId::of(&self.key.public())
    }
}

/// A device whose keys are made of repeated seed bytes.
pub(crate) fn fixed(sign: u8, noise: u8, name: &str, platform: &str) -> Fixed {
    Fixed {
        key: DeviceKey::from_seed(&[sign; 32]),
        noise: *KeyPair::from_secret(&[noise; 32]).public().as_bytes(),
        name: Text::new(name, Limit::Name).unwrap(),
        platform: Text::new(platform, Limit::Platform).unwrap(),
    }
}

/// A: the Mac, signing seed `0x01`, Noise seed `0x11`.
pub(crate) fn a() -> Fixed {
    fixed(0x01, 0x11, "mac", "macos")
}

/// B: the server, signing seed `0x02`, Noise seed `0x12`.
pub(crate) fn b() -> Fixed {
    fixed(0x02, 0x12, "vps", "linux")
}

/// The enrolment key of the vectors, seed `0x03`.
pub(crate) fn enroll_key() -> DeviceKey {
    DeviceKey::from_seed(&[0x03; 32])
}

/// Signs the next entry of `log` with `key` under `signer` and appends it.
pub(crate) fn push(log: &mut Log, key: &DeviceKey, signer: KeyId, body: Body) -> Entry {
    let entry = log.next(signer, body).unwrap().sign(key);
    log.append(entry.clone()).unwrap();
    entry
}

/// The first chain: genesis A, add B by A, rename B to `box`, remove B.
pub(crate) fn first_chain() -> (Log, Vec<Entry>) {
    let (a, b) = (a(), b());
    let mut log = Log::default();
    let genesis: Unsigned = Log::genesis(LOG, a.record(&LOG));
    let first = genesis.sign(&a.key);
    log.append(first.clone()).unwrap();
    let mut entries = vec![first];
    entries.push(push(
        &mut log,
        &a.key,
        a.id(),
        Body::AddDevice(b.record(&LOG)),
    ));
    let name = Text::new("box", Limit::Name).unwrap();
    entries.push(push(&mut log, &a.key, a.id(), Body::Rename(b.id(), name)));
    entries.push(push(&mut log, &a.key, a.id(), Body::Remove(b.id())));
    (log, entries)
}

/// The second chain: genesis A, an enrolment key by A, B added with that key.
pub(crate) fn second_chain() -> (Log, Vec<Entry>) {
    let (a, b, key) = (a(), b(), enroll_key());
    let mut log = Log::default();
    let first = Log::genesis(LOG, a.record(&LOG)).sign(&a.key);
    log.append(first.clone()).unwrap();
    let mut entries = vec![first];
    let enroll = EnrollKey {
        key: key.public(),
        expires_at: 1_767_225_600,
        label: Text::new("ci", Limit::Label).unwrap(),
    };
    entries.push(push(&mut log, &a.key, a.id(), Body::EnrollKey(enroll)));
    let signer = KeyId::of(&key.public());
    entries.push(push(
        &mut log,
        &key,
        signer,
        Body::AddDevice(b.record(&LOG)),
    ));
    (log, entries)
}
