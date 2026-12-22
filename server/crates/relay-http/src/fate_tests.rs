//! Unit tests for `Fates`: separate grants on the same `(Sub, DeviceId)` do not overwrite each
//! other, renewals stay scoped to their grant, revocation ends only the targeted grant, and
//! a grant that ended is remembered for the sockets still opening under it.

use super::{ENDED_KEPT, Fates, OtherGrant};
use relay_domain::{Close, DeviceId, Moment, Sub};

fn sub(s: &str) -> Sub {
    Sub::new(s)
}

fn dev(byte: u8) -> DeviceId {
    DeviceId::parse(&format!("{byte:02x}").repeat(16)).unwrap()
}

fn renewed_of(watch: &super::Watch) -> Option<u64> {
    watch.grant_rx.as_ref().and_then(|rx| rx.borrow().renewed)
}

#[test]
fn second_grant_on_same_device_does_not_overwrite_first() {
    let fates = Fates::default();
    let (a, d) = (sub("acct"), dev(1));
    let (g1, g2) = ([1_u8; 32], [2_u8; 32]);
    let w1 = fates.granted(&a, &d, (100, Some(g1)));
    let w2 = fates.granted(&a, &d, (200, Some(g2)));

    assert_eq!(fates.renewed(&a, &d, (500, Some(g2))), Ok(true));
    assert_eq!((renewed_of(&w1), renewed_of(&w2)), (None, Some(500)));
    assert_eq!(fates.renewed(&a, &d, (600, Some(g1))), Ok(true));
    assert_eq!((renewed_of(&w1), renewed_of(&w2)), (Some(600), Some(500)));
}

#[test]
fn unknown_or_closed_grant_is_refused_while_another_lives() {
    let fates = Fates::default();
    let (a, d) = (sub("acct"), dev(1));
    let (g1, g2, g3) = ([1_u8; 32], [2_u8; 32], [3_u8; 32]);
    let _w1 = fates.granted(&a, &d, (100, Some(g1)));
    let w2 = fates.granted(&a, &d, (200, Some(g2)));

    assert_eq!(fates.renewed(&a, &d, (700, Some(g3))), Err(OtherGrant));
    assert_eq!(fates.renewed(&a, &d, (700, None)), Err(OtherGrant));
    drop(w2);
    assert_eq!(fates.renewed(&a, &d, (800, Some(g2))), Err(OtherGrant));
    assert_eq!(fates.renewed(&a, &d, (900, Some(g1))), Ok(true));
}

#[test]
fn a_revoked_session_ends_only_its_own_sockets() {
    let fates = Fates::default();
    let (a, b, d) = (sub("acct-a"), sub("acct-b"), dev(2));
    let (g1, g2) = ([10_u8; 32], [20_u8; 32]);
    let revoked = |w: &super::Watch| w.grant_rx.as_ref().unwrap().borrow().revoked;

    let w1 = fates.granted(&a, &d, (100, Some(g1)));
    let w2 = fates.granted(&a, &d, (100, Some(g2)));
    let bare = fates.granted(&a, &dev(4), (100, None));
    let wb = fates.granted(&b, &d, (100, Some(g1)));

    let now = Moment::from_millis(0);
    assert_eq!(fates.revoke(&a, Some(&g1), now), 1);
    assert!(revoked(&w1) && !revoked(&w2) && !revoked(&bare) && !revoked(&wb));

    // A session that named no grant ends the sockets opened under none, not another session's.
    assert_eq!(fates.revoke(&a, None, now), 1);
    assert!(revoked(&bare) && !revoked(&w2) && !revoked(&wb));
}

#[test]
fn renewed_never_shrinks_deadline() {
    let fates = Fates::default();
    let (a, d) = (sub("acct"), dev(3));
    let g = [7_u8; 32];
    let w1 = fates.granted(&a, &d, (100, Some(g)));

    assert_eq!(fates.renewed(&a, &d, (500, Some(g))), Ok(true));
    assert_eq!(fates.renewed(&a, &d, (300, Some(g))), Ok(true));
    assert_eq!(renewed_of(&w1), Some(500));
}

#[test]
fn dropping_watches_cleans_entries_only_after_last_drop() {
    let fates = Fates::default();
    let (a, d) = (sub("acct"), dev(3));
    let g = [7_u8; 32];
    let w1 = fates.granted(&a, &d, (100, Some(g)));
    let w2 = fates.granted(&a, &d, (100, Some(g)));

    drop(w1);
    assert_eq!(fates.renewed(&a, &d, (600, Some(g))), Ok(true));
    assert_eq!(renewed_of(&w2), Some(600));
    drop(w2);
    assert_eq!(fates.renewed(&a, &d, (700, Some(g))), Ok(false));
    let state = fates.lock();
    assert!(state.devices.is_empty());
    assert!(state.grants.is_empty());
}

#[test]
fn a_grant_that_ended_ends_the_sockets_still_opening_under_it_and_no_other() {
    let fates = Fates::default();
    let (a, b, d) = (sub("acct-a"), sub("acct-b"), dev(5));
    let (g1, g2) = ([1_u8; 32], [2_u8; 32]);
    let verdict = |account: &Sub, grant| fates.granted(account, &d, (100, grant)).verdict();
    let now = Moment::from_millis(0);

    assert_eq!(fates.revoke(&a, Some(&g1), now), 0);
    assert_eq!(fates.revoke(&a, None, now), 0);
    assert_eq!(verdict(&a, Some(g1)), Some(Close::Token));
    for (account, grant) in [(&a, Some(g2)), (&a, None), (&b, Some(g1))] {
        assert_eq!(verdict(account, grant), None);
    }

    // The next end past its time lets it go: what is remembered stays small.
    fates.revoke(&b, Some(&g2), now.after(ENDED_KEPT));
    assert_eq!(fates.lock().ended.len(), 1);
}
