//! Tests of `grants`.

use super::*;

fn grant(chat: &str) -> Grant {
    Grant {
        chat: chat.into(),
        project: PathBuf::from("/p"),
    }
}

#[test]
fn a_token_finds_its_grant_and_no_other_token_does() {
    let grants = Grants::default();
    grants.give("a".repeat(64), grant("c1"));
    grants.give("b".repeat(64), grant("c2"));
    assert_eq!(grants.find(&"a".repeat(64)), Some(grant("c1")));
    assert_eq!(grants.find(&"b".repeat(64)), Some(grant("c2")));
    assert_eq!(grants.find(&"a".repeat(63)), None);
    assert_eq!(grants.find(""), None);
}

#[test]
fn a_chat_holds_one_grant_and_its_token_is_refused_once_taken_back() {
    let grants = Grants::default();
    grants.give("old".into(), grant("c1"));
    grants.give("new".into(), grant("c1"));
    assert_eq!(grants.find("old"), None);
    assert_eq!(grants.find("new"), Some(grant("c1")));
    grants.revoke("c1");
    assert_eq!(grants.find("new"), None);
    grants.give("again".into(), grant("c2"));
    grants.revoke_all();
    assert_eq!(grants.find("again"), None);
}

#[test]
fn equal_bytes_are_told_from_unequal_ones_of_any_length() {
    assert!(same(b"token", b"token"));
    assert!(!same(b"token", b"tokem"));
    assert!(!same(b"token", b"token!"));
    assert!(same(b"", b""));
}
