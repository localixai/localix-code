//! Unit tests of the states kept in memory: the least-recently used goes first, a kept state never
//! moves back, a build that began before a write is not kept where nothing is, and one kept over an
//! older state tells the devices gone between them.

use super::Cache;
use crate::TrustLog;
use crate::ports::tests::{Store, now_of};
use crate::trust::tests::{Real, Wall, account, device, entry, public, rename};
use relay_domain::{Body, KeyId, LogState, Sub};
use std::sync::Arc;

#[test]
fn a_kept_state_never_moves_back_and_a_build_older_than_a_write_is_not_kept() {
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let mut one = LogState::empty();
    one.apply(&genesis, &Real).unwrap();
    let mut two = one.clone();
    two.apply(&rename(&genesis, "two"), &Real).unwrap();
    let (one, two) = (Arc::new(one), Arc::new(two));
    let mut cache = Cache::new(8);
    let kept = |cache: &mut Cache| cache.get(&account()).map(|state| state.seq());
    let began = cache.epoch();
    cache.written(&account(), &two);
    assert_eq!(kept(&mut cache), None, "a write alone keeps nothing");
    cache.built(&account(), Arc::clone(&one), began);
    assert_eq!(kept(&mut cache), None, "it began before the write");
    let now = cache.epoch();
    cache.built(&account(), Arc::clone(&one), now);
    assert_eq!(kept(&mut cache), Some(1));
    cache.built(&account(), Arc::clone(&two), began);
    assert_eq!(kept(&mut cache), Some(2), "over an older one always");
    let answer = cache.built(&account(), Arc::clone(&one), cache.epoch());
    assert_eq!((answer.seq(), kept(&mut cache)), (2, Some(2)));
    cache.written(&account(), &one);
    assert_eq!(kept(&mut cache), Some(2));
}

#[test]
fn a_state_read_over_an_older_kept_one_tells_whom_the_log_lost_between_them() {
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let add = entry(2, genesis.hash(&Real), 1, Body::AddDevice(device(2)));
    let laptop = KeyId::of_key(&Real, &public(2));
    let removal = entry(3, add.hash(&Real), 1, Body::Remove(laptop));
    let mut two = LogState::empty();
    two.apply(&genesis, &Real).unwrap();
    two.apply(&add, &Real).unwrap();
    let mut three = two.clone();
    three.apply(&removal, &Real).unwrap();
    let three = Arc::new(three);
    let mut cache = Cache::new(8);
    // Two reads that began together, one before a write came to the log and one after.
    let began = cache.epoch();
    cache.built(&account(), Arc::new(two), began);
    assert_eq!(cache.cleared(&account()), None);
    cache.built(&account(), Arc::clone(&three), began);
    let gone = vec![laptop.device()];
    assert_eq!(cache.cleared(&account()), Some((three, gone)));
}

#[test]
fn cache_evicts_least_recently_used_account_past_capacity() {
    let store = Arc::new(Store::default());
    let log = TrustLog::with_capacity(
        Arc::clone(&store) as _,
        Arc::new(Real),
        Arc::new(Wall(0)),
        2,
    );
    let (a, b, c) = (Sub::new("a"), Sub::new("b"), Sub::new("c"));
    now_of(log.state(&a)).unwrap();
    now_of(log.state(&b)).unwrap();
    // Touch `a` so `b` becomes least-recently used.
    now_of(log.state(&a)).unwrap();
    now_of(log.state(&c)).unwrap();
    let cache = log.cache();
    assert_eq!(cache.states.len(), 2);
    assert!(cache.states.contains_key(&a));
    assert!(cache.states.contains_key(&c));
    assert!(!cache.states.contains_key(&b));
}
