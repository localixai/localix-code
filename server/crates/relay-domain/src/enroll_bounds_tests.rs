//! Unit tests of the bounds: new requests counted per account and per device, the wait a
//! limited request is told, and the block after refusals, all judged on the wall clock.

use super::Bounds;
use crate::enroll::tests::{RULES, at, device};

#[test]
fn an_account_makes_three_new_requests_in_its_window() {
    let mut b = Bounds::default();
    for (n, secs) in [(1, 0), (2, 10), (3, 20)] {
        assert_eq!(b.admit(&RULES, &device(n), at(secs)), Ok(()));
    }
    assert_eq!(b.admit(&RULES, &device(4), at(30)), Err(570));
    assert_eq!(b.admit(&RULES, &device(4), at(600)), Ok(()));
}

#[test]
fn one_device_makes_at_most_its_own_bound() {
    let mut b = Bounds::default();
    assert_eq!(b.admit(&RULES, &device(1), at(0)), Ok(()));
    assert_eq!(b.admit(&RULES, &device(1), at(5)), Ok(()));
    assert_eq!(b.admit(&RULES, &device(1), at(9)), Err(591));
    assert_eq!(b.admit(&RULES, &device(2), at(9)), Ok(()));
}

#[test]
fn three_refusals_block_new_requests_for_an_hour() {
    let mut b = Bounds::default();
    for secs in [0, 1, 2] {
        b.refusal(&RULES, at(secs));
    }
    assert_eq!(b.blocked_until, Some(at(3602)));
    assert_eq!(b.admit(&RULES, &device(1), at(10)), Err(3592));
    assert_eq!(b.admit(&RULES, &device(1), at(3602)), Ok(()));
}

#[test]
fn refusals_spread_past_the_window_do_not_block() {
    let mut b = Bounds::default();
    for secs in [0, 400, 800] {
        b.refusal(&RULES, at(secs));
    }
    assert_eq!(b.blocked_until, None);
}
