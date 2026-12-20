//! Unit tests of the headers: the subprotocol among others, the bearer scheme without case.

use super::{bearer, offers_subprotocol};

#[test]
fn the_subprotocol_is_found_in_any_list_and_only_exactly() {
    assert!(offers_subprotocol(["localix-relay.v2"]));
    assert!(offers_subprotocol(["chat, localix-relay.v2"]));
    assert!(offers_subprotocol(["chat", " localix-relay.v2 "]));
    // The version before, and another case, are not this one.
    assert!(!offers_subprotocol(["localix-relay.v1"]));
    assert!(!offers_subprotocol(["LOCALIX-RELAY.V2"]));
    assert!(!offers_subprotocol([]));
}

#[test]
fn a_bearer_token_is_one_word_after_the_scheme() {
    assert_eq!(bearer("Bearer t.e.st"), Some("t.e.st"));
    assert_eq!(bearer("bearer  abc"), Some("abc"));
    assert_eq!(bearer("Basic abc"), None);
    assert_eq!(bearer("Bearer "), None);
    assert_eq!(bearer("Bearer a b"), None);
    assert_eq!(bearer("Bearer"), None);
}
