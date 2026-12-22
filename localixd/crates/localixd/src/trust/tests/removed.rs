//! The devices a log removed, as access reads them at each new connection without replaying the
//! log (S1): over random histories they are the ones the replayed state holds removed, never an
//! enrolment key's id nor a device let in again (V1; seeded, so a failure repeats).

use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

use super::*;

fn removed(home: &Path) -> Vec<String> {
    let (_devices, removed) = store::known(home);
    removed.iter().map(ToString::to_string).collect()
}

/// One entry tried: `kind` of `whom`, signed by the first device or, as a join, by a key.
fn step(log: &mut Log, kind: u8, whom: u8) {
    let device = |n: u8| DeviceKey::from_seed(&[n; 32]);
    let (target, key) = (device(1 + whom % 5), device(0x80 + whom % 5));
    let signer = (1..6).map(device).find(|each| {
        log.state()
            .is_some_and(|state| state.devices().contains_key(&KeyId::of(&each.public())))
    });
    let signer = signer.unwrap();
    let (signer, body) = match kind % 5 {
        0 => (signer, Body::AddDevice(record(&target))),
        1 => (signer, Body::Remove(KeyId::of(&target.public()))),
        2 => (signer, Body::Remove(KeyId::of(&key.public()))),
        3 => {
            let label = Text::new("ci", Limit::Label).unwrap();
            let key = localixd_trust::EnrollKey {
                key: key.public(),
                expires_at: 1_767_225_600,
                label,
            };
            (signer, Body::EnrollKey(key))
        }
        _ => (key, Body::AddDevice(record(&target))),
    };
    let entry = log.next(KeyId::of(&signer.public()), body).unwrap();
    // One the log's rules refuse leaves it as it was.
    let _taken = log.append(entry.sign(&signer));
}

proptest! {
    #![proptest_config(Config {
        cases: 128,
        rng_seed: RngSeed::Fixed(20_261_223),
        failure_persistence: None,
        ..Config::default()
    })]

    #[test]
    fn the_removed_are_the_states(steps in prop::collection::vec(any::<(u8, u8)>(), 0..32)) {
        let own = DeviceKey::from_seed(&[1; 32]);
        let mut log = Log::default();
        log.append(Log::genesis(LOG, record(&own)).sign(&own)).unwrap();
        for (kind, whom) in steps {
            step(&mut log, kind, whom);
        }
        let state = log.state().unwrap();
        let held: Vec<String> = state.removed().iter().map(ToString::to_string).collect();
        let home = tempfile::TempDir::new().unwrap();
        let kept = Kept { log, ..Kept::default() };
        store::write(home.path(), &kept, &KeyId::of(&own.public())).unwrap();
        prop_assert_eq!(removed(home.path()), held);
    }
}

/// A log with an entry that does not read names nobody removed, as one with no file.
#[test]
fn a_log_that_does_not_read_names_nobody_removed() {
    let (own, other) = (
        DeviceKey::from_seed(&[1; 32]),
        DeviceKey::from_seed(&[2; 32]),
    );
    let id = KeyId::of(&other.public());
    let mut log = Log::default();
    log.append(Log::genesis(LOG, record(&own)).sign(&own))
        .unwrap();
    let log = grown(&log, &own, Body::AddDevice(record(&other)));
    let log = grown(&log, &own, Body::Remove(id));
    let home = tempfile::TempDir::new().unwrap();
    assert_eq!(removed(home.path()), Vec::<String>::new());
    let kept = Kept {
        log,
        ..Kept::default()
    };
    store::write(home.path(), &kept, &KeyId::of(&own.public())).unwrap();
    assert_eq!(removed(home.path()), [id.to_string()]);
    let at = home
        .path()
        .join(super::super::TRUST_FOLDER)
        .join(super::super::LOG_FILE);
    let text = std::fs::read_to_string(&at).unwrap();
    let mut file: serde_json::Value = serde_json::from_str(&text).unwrap();
    file["entries"].as_array_mut().unwrap().push("AAAA".into());
    std::fs::write(&at, file.to_string()).unwrap();
    assert_eq!(removed(home.path()), Vec::<String>::new());
}
