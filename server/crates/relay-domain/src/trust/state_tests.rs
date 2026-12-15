//! Unit tests of the log's state, as properties over generated chains: the state is the same
//! however the entries are split into reads, and a refused entry leaves the state as it was.

use crate::trust::tests::{LOG, Real, device, device_a, enroll_key, id, next, public, text};
use crate::trust::{Body, EnrollKey, Entry, LogField, LogState};
use alloc::vec::Vec;
use proptest::prelude::*;

/// The state after `entries`, every one taken.
fn state_of(entries: &[Entry]) -> LogState {
    let mut state = LogState::empty();
    for entry in entries {
        state.apply(entry, &Real).unwrap();
    }
    state
}

/// What a generated step asks for.
#[derive(Clone, Copy, Debug)]
enum Step {
    Add(u8),
    Remove(u8),
    Rename(u8),
    Key(u8),
    AddByKey(u8, u8),
}

fn any_step() -> impl Strategy<Value = Step> {
    let seed = 2u8..8;
    prop_oneof![
        seed.clone().prop_map(Step::Add),
        seed.clone().prop_map(Step::Remove),
        seed.clone().prop_map(Step::Rename),
        (20u8..24).prop_map(Step::Key),
        (20u8..24, seed).prop_map(|(k, s)| Step::AddByKey(k, s)),
    ]
}

/// The entry `step` makes after `tip`, signed by device A or the step's key.
fn entry_of(step: Step, tip: &Entry) -> Entry {
    let dev = |s: u8| device(&LOG, (s, s + 0x40), "d", "linux");
    let (signer, body) = match step {
        Step::Add(s) => (0x01, Body::AddDevice(dev(s))),
        Step::Remove(s) => (0x01, Body::Remove(id(s))),
        Step::Rename(s) => (0x01, Body::Rename(id(s), text(LogField::Name, "renamed"))),
        Step::Key(k) => (
            0x01,
            Body::EnrollKey(EnrollKey {
                key_pub: public(k),
                ..enroll_key()
            }),
        ),
        Step::AddByKey(k, s) => (k, Body::AddDevice(dev(s))),
    };
    next(&LOG, Some(tip), signer, body)
}

/// A chain from A's genesis through the steps the rules take; the others are dropped.
fn chain_of(steps: &[Step]) -> Vec<Entry> {
    let mut chain = Vec::from([next(&LOG, None, 0x01, Body::Genesis(device_a()))]);
    let mut state = state_of(&chain);
    for step in steps {
        let entry = entry_of(*step, chain.last().unwrap());
        if state.apply(&entry, &Real).is_ok() {
            chain.push(entry);
        }
    }
    chain
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn the_state_is_the_same_however_the_reads_are_split(
        steps in proptest::collection::vec(any_step(), 0..14),
        cuts in proptest::collection::vec(any::<prop::sample::Index>(), 0..4),
    ) {
        let chain = chain_of(&steps);
        let whole = state_of(&chain);
        let mut points: Vec<usize> = cuts.iter().map(|c| c.index(chain.len() + 1)).collect();
        points.sort_unstable();
        let mut synced = LogState::empty();
        let mut from = 0;
        for to in points.into_iter().chain([chain.len()]) {
            let page: Vec<Entry> = chain[from..to].iter().map(|e| Entry::parse(e.bytes()).unwrap()).collect();
            let mut rebuilt = synced.clone();
            for entry in &page {
                rebuilt.apply(entry, &Real).unwrap();
            }
            synced = rebuilt;
            from = to;
        }
        prop_assert_eq!(synced, whole);
    }

    #[test]
    fn a_refused_entry_changes_nothing(
        steps in proptest::collection::vec(any_step(), 0..8),
        step in any_step(),
        flip in any::<prop::sample::Index>(),
        bit in 0u8..8,
    ) {
        let chain = chain_of(&steps);
        let state = state_of(&chain);
        let mut bytes = entry_of(step, chain.last().unwrap()).bytes().to_vec();
        let at = flip.index(bytes.len());
        bytes[at] ^= 1 << bit;
        let mut after = state.clone();
        let taken = Entry::parse(&bytes).and_then(|entry| after.apply(&entry, &Real));
        prop_assert!(taken.is_err());
        prop_assert_eq!(after, state);
    }
}
