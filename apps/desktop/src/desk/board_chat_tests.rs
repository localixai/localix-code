//! A card run in a chat: a new chat of the companion kind, given its first message once its page
//! has linked, once, and nothing once it closed.

use std::sync::Arc;

use super::super::tests::{caller, desk};
use crate::kind::testing::{ECHO, Echo};
use crate::testing::Scratch;

static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..ECHO
};

/// The first messages the chat's kind was told, oldest first.
fn starts(echo: &Echo) -> Vec<String> {
    (echo.heard().iter())
        .filter_map(|heard| heard.strip_prefix("told start "))
        .map(String::from)
        .collect()
}

#[test]
fn a_card_run_in_a_chat_opens_a_new_chat_told_its_first_message_once_linked_and_once() {
    let echo = Arc::new(Echo {
        about: Some(&CHAT),
        companion: true,
        ..Echo::default()
    });
    crate::kind::install(vec![Arc::clone(&echo) as Arc<dyn crate::kind::Kind>]);
    let scratch = Scratch::new();
    let desk = desk();
    let me = caller(&desk, scratch.path(), None);

    let key = desk.worker_chat(&me.call(), "Work card c3").unwrap();
    assert_eq!(key, "c1");
    // Not linked yet: nothing is told.
    assert!(starts(&echo).is_empty());

    desk.chat_ready(&key);
    assert_eq!(starts(&echo), ["Work card c3"]);
    // Its page linked again: the message is not sent twice.
    desk.chat_ready(&key);
    assert_eq!(starts(&echo), ["Work card c3"]);

    // A second card opens a chat of its own; closed before it linked, it is told nothing.
    let other = desk.worker_chat(&me.call(), "Work card c4").unwrap();
    assert_ne!(other, key);
    desk.forget_chat(&other);
    assert!(crate::lock(&desk.chats.1).is_empty());
}
