//! Tests of `board_run`.

use serde_json::json;

use super::*;

#[test]
fn another_action_is_the_boards_and_a_run_outside_a_chat_is_refused() {
    let accept = json!({"op": "accept", "card": "c1"});
    assert_eq!(prepared(accept.clone()).unwrap(), (accept, None));
    let elsewhere = prepared(json!({"op": "run", "card": "c1", "agent": "codex"}));
    assert_eq!(
        elsewhere.unwrap_err(),
        "a card runs in a chat (`chat`), not `codex`"
    );
    assert!(prepared(json!({"op": "run", "card": "c1"})).is_err());
}

#[test]
fn a_run_in_a_chat_names_its_worker_and_carries_the_first_message_alone() {
    let (action, run) = prepared(json!({"op": "run", "card": "C3", "agent": "chat"})).unwrap();
    assert_eq!(action["who"], "chat-c3");
    let Some(Started { prompt }) = run else {
        panic!("not a chat: {run:?}");
    };
    for told in ["card c3", "worker chat-c3", "`.localix/board.json`"] {
        assert!(prompt.contains(told), "{told}: {prompt}");
    }
}
