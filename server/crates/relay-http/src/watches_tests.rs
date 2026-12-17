//! Unit tests of the account's held requests: at most so many an account, a change of one account
//! wakes its holders and no other's, a holder that goes frees its place, and the revision of an
//! answer is a word of its bytes alone.

use super::{Watches, revision};
use relay_domain::Sub;

#[tokio::test]
async fn a_change_wakes_the_accounts_holders_and_no_others() {
    let watches = Watches::new(4);
    let (a, b) = (Sub::new("a"), Sub::new("b"));
    let mut mine = watches.hold(&a).unwrap();
    let mut theirs = watches.hold(&b).unwrap();
    watches.changed(&a);
    assert!(mine.changed().await);
    let quiet = tokio::time::timeout(std::time::Duration::from_millis(50), theirs.changed());
    assert!(quiet.await.is_err(), "another account's change woke it");
}

#[tokio::test]
async fn a_change_before_the_holder_waits_is_not_lost() {
    let watches = Watches::new(4);
    let a = Sub::new("a");
    let mut held = watches.hold(&a).unwrap();
    watches.changed(&a);
    assert!(held.changed().await);
}

#[test]
fn an_account_holds_at_most_its_bound_and_a_holder_that_goes_frees_its_place() {
    let watches = Watches::new(2);
    let a = Sub::new("a");
    let one = watches.hold(&a).unwrap();
    let _two = watches.hold(&a).unwrap();
    assert!(watches.hold(&a).is_none());
    assert!(watches.hold(&Sub::new("b")).is_some());
    assert_eq!(watches.held(), 2);
    drop(one);
    assert!(watches.hold(&a).is_some());
}

#[test]
fn a_change_with_nobody_holding_keeps_nothing() {
    let watches = Watches::new(2);
    watches.changed(&Sub::new("a"));
    assert_eq!(watches.held(), 0);
    assert_eq!(watches.accounts(), 0);
}

#[test]
fn the_revision_is_a_word_of_the_answer_alone() {
    use relay_crypto::Ed25519Sha256;
    use relay_domain::Crypto as _;
    let hash = |b: &[u8]| revision(Ed25519Sha256.sha256(b));
    assert_eq!(hash(b"[]"), hash(b"[]"));
    assert_ne!(hash(b"[]"), hash(b"[{}]"));
    assert_eq!(hash(b"[]").len(), 16);
    assert!(hash(b"[]").bytes().all(|b| b.is_ascii_hexdigit()));
}
