//! Unit tests of `apply`: every refusal by name and with the state unchanged, and what each kind
//! changes. The properties over generated chains are `state_tests.rs`'s.

use super::Change;
use crate::trust::tests::{
    LOG, Real, chain_one, chain_two, device, device_b, enroll_key, id, next, public, text,
};
use crate::trust::{
    Body, DeviceRecord, EnrollKey, Entry, KeyId, KeyRecord, LOG_MOST, LogField, LogRefusal,
    LogState, Unsigned,
};
use alloc::vec::Vec;

/// The state after `entries`, every one taken.
fn state_of(entries: &[Entry]) -> LogState {
    let mut state = LogState::empty();
    for entry in entries {
        state.apply(entry, &Real).unwrap();
    }
    state
}

/// `entry` refused by `state` for `refusal`, the state unchanged.
fn refused(state: &LogState, entry: &Entry, refusal: LogRefusal) {
    let mut after = state.clone();
    assert_eq!(after.apply(entry, &Real), Err(refusal));
    assert_eq!(&after, state);
}

#[test]
fn each_kind_changes_what_it_says() {
    let one = chain_one();
    let mut state = LogState::empty();
    let changes: Vec<Change> = one.iter().map(|e| state.apply(e, &Real).unwrap()).collect();
    assert_eq!(
        changes,
        [
            Change::Genesis(id(0x01)),
            Change::Added {
                device: id(0x02),
                key_expires: None
            },
            Change::Renamed(id(0x02)),
            Change::RemovedDevice(id(0x02)),
        ]
    );
    assert_eq!(state.log_id(), Some(&LOG));
    assert_eq!(state.head(), &one[3].hash(&Real));
    let mut state = LogState::empty();
    let changes: Vec<Change> = chain_two()
        .iter()
        .map(|e| state.apply(e, &Real).unwrap())
        .collect();
    assert_eq!(changes[1], Change::KeyAdded(id(0x03)));
    assert_eq!(
        changes[2],
        Change::Added {
            device: id(0x02),
            key_expires: Some(1_767_225_600)
        }
    );
    assert!(state.trusts(&id(0x02).device()));
}

#[test]
fn a_rename_is_kept_and_a_removed_device_may_come_back() {
    let one = chain_one();
    let renamed = state_of(&one[..3]);
    assert_eq!(renamed.devices()[&id(0x02)].name.as_str(), "box");
    let state = state_of(&one);
    assert!(!state.trusts(&id(0x02).device()));
    let again = next(&LOG, Some(&one[3]), 0x01, Body::AddDevice(device_b()));
    let mut back = state;
    back.apply(&again, &Real).unwrap();
    assert_eq!(back.devices()[&id(0x02)].added_seq, 5);
}

#[test]
fn the_contracts_shared_refusals() {
    let one = chain_one();
    let two = chain_two();
    let after_genesis = state_of(&one[..1]);
    let mut forged = one[1].bytes().to_vec();
    *forged.last_mut().unwrap() ^= 1;
    refused(
        &after_genesis,
        &Entry::parse(&forged).unwrap(),
        LogRefusal::BadSignature,
    );
    let foreign = next(&LOG, Some(&two[1]), 0x01, Body::AddDevice(device_b()));
    let foreign = Unsigned {
        seq: 2,
        ..foreign.unsigned().clone()
    };
    refused(
        &after_genesis,
        &foreign.clone().signed(sign(0x01, &foreign)),
        LogRefusal::NotNext,
    );
    refused(&after_genesis, &one[2], LogRefusal::NotNext);
    let second = next(&LOG, Some(&one[0]), 0x02, Body::Genesis(device_b()));
    refused(&after_genesis, &second, LogRefusal::GenesisExists);
    let last = next(&LOG, Some(&one[0]), 0x01, Body::Remove(id(0x01)));
    refused(&after_genesis, &last, LogRefusal::LastDevice);
    let mut bad_pop = device_b();
    bad_pop.pop[0] ^= 1;
    let bad = next(&LOG, Some(&one[0]), 0x01, Body::AddDevice(bad_pop));
    refused(&after_genesis, &bad, LogRefusal::BadPop);
    let state = state_of(&two);
    let reuse = next(
        &LOG,
        Some(&two[2]),
        0x03,
        Body::AddDevice(device(&LOG, (0x04, 0x14), "c", "ios")),
    );
    refused(&state, &reuse, LogRefusal::KeyConsumed);
}

fn sign(seed: u8, unsigned: &Unsigned) -> [u8; 64] {
    crate::trust::tests::sign_with(seed, &unsigned.bytes())
}

#[test]
fn the_place_of_an_entry_is_checked_before_anything_else() {
    let one = chain_one();
    let empty = LogState::empty();
    refused(&empty, &one[1], LogRefusal::NotNext);
    let add_first = Unsigned {
        seq: 1,
        prev: [0; 32],
        ..one[1].unsigned().clone()
    };
    refused(
        &empty,
        &add_first.clone().signed(sign(0x01, &add_first)),
        LogRefusal::NoGenesis,
    );
    let late_genesis = Unsigned {
        seq: 2,
        ..one[0].unsigned().clone()
    };
    refused(
        &empty,
        &late_genesis.clone().signed(sign(0x01, &late_genesis)),
        LogRefusal::NotNext,
    );
    let state = state_of(&one[..1]);
    let other = Unsigned {
        log_id: [9; 16],
        ..one[1].unsigned().clone()
    };
    refused(
        &state,
        &other.clone().signed(sign(0x01, &other)),
        LogRefusal::OtherLog,
    );
    let mut full = state;
    full.seq = LOG_MOST;
    let over = Unsigned {
        seq: LOG_MOST + 1,
        prev: *full.head(),
        ..one[1].unsigned().clone()
    };
    refused(
        &full,
        &over.clone().signed(sign(0x01, &over)),
        LogRefusal::Full,
    );
}

#[test]
fn only_a_key_of_the_log_signs() {
    let one = chain_one();
    let two = chain_two();
    let state = state_of(&one[..1]);
    let stranger = next(&LOG, Some(&one[0]), 0x05, Body::Remove(id(0x01)));
    refused(&state, &stranger, LogRefusal::UnknownSigner);
    let impostor = Unsigned {
        signer: id(0x02),
        ..one[0].unsigned().clone()
    };
    refused(
        &LogState::empty(),
        &impostor.clone().signed(sign(0x02, &impostor)),
        LogRefusal::UnknownSigner,
    );
    let keyed = state_of(&two[..2]);
    let key_renames = next(
        &LOG,
        Some(&two[1]),
        0x03,
        Body::Rename(id(0x01), text(LogField::Name, "x")),
    );
    refused(&keyed, &key_renames, LogRefusal::UnknownSigner);
}

#[test]
fn targets_and_ids_are_checked() {
    let one = chain_one();
    let two = chain_two();
    let state = state_of(&one[..2]);
    let tip = Some(&one[1]);
    let rename = next(
        &LOG,
        tip,
        0x01,
        Body::Rename(id(0x07), text(LogField::Name, "x")),
    );
    refused(&state, &rename, LogRefusal::UnknownTarget);
    refused(
        &state,
        &next(&LOG, tip, 0x01, Body::Remove(id(0x07))),
        LogRefusal::UnknownTarget,
    );
    refused(
        &state,
        &next(&LOG, tip, 0x01, Body::AddDevice(device_b())),
        LogRefusal::IdTaken,
    );
    let key_of_device = EnrollKey {
        key_pub: public(0x02),
        ..enroll_key()
    };
    refused(
        &state,
        &next(&LOG, tip, 0x01, Body::EnrollKey(key_of_device)),
        LogRefusal::IdTaken,
    );
    let used = state_of(&two);
    let remove_used = next(&LOG, Some(&two[2]), 0x01, Body::Remove(id(0x03)));
    refused(&used, &remove_used, LogRefusal::UnknownTarget);
    let mut open = state_of(&two[..2]);
    let remove_open = next(&LOG, Some(&two[1]), 0x01, Body::Remove(id(0x03)));
    assert_eq!(
        open.apply(&remove_open, &Real),
        Ok(Change::RemovedKey(id(0x03)))
    );
    assert_eq!(open.keys().len(), 0);
}

#[test]
fn the_log_holds_at_most_64_devices_and_16_open_keys() {
    let one = chain_one();
    let mut state = state_of(&one[..1]);
    let a = state.devices()[&id(0x01)].clone();
    for n in 0..63u8 {
        let record = DeviceRecord {
            added_seq: 1,
            ..a.clone()
        };
        state.devices.insert(KeyId::new([n; 16]), record);
    }
    let add = next(&LOG, Some(&one[0]), 0x01, Body::AddDevice(device_b()));
    refused(&state, &add, LogRefusal::TooManyDevices);
    let mut keyed = state_of(&one[..1]);
    for n in 0..16u8 {
        let record = KeyRecord {
            key_pub: [n; 32],
            expires_at: 0,
            label: text(LogField::Label, "k"),
            consumed_by: None,
        };
        keyed.keys.insert(KeyId::new([n; 16]), record);
    }
    let key = next(&LOG, Some(&one[0]), 0x01, Body::EnrollKey(enroll_key()));
    refused(&keyed, &key, LogRefusal::TooManyKeys);
    keyed
        .keys
        .values_mut()
        .for_each(|k| k.consumed_by = Some(id(0x01)));
    assert!(keyed.clone().apply(&key, &Real).is_ok());
}
