//! A turn as localixd tells it, message by message.
#![allow(
    clippy::indexing_slicing,
    clippy::needless_pass_by_value,
    reason = "messages made for a test: a broken one fails it"
)]

use super::{Outcome, Turn};
use crate::connection::Heard;
use crate::protocol::{Agent, Client, Event, Peer};
use serde_json::{Value, json};

fn heard(message: Value) -> Heard {
    heard_by(&mut Peer::new(), message)
}

/// The same of a connection that is told more than once: only what it was asked is withdrawn.
fn heard_by(peer: &mut Peer<Client, Agent, ()>, message: Value) -> Heard {
    let mut message = message;
    message["jsonrpc"] = json!("2.0");
    match peer.receive(&message.to_string()).next().unwrap() {
        Event::Request(asked) => Heard::Request(asked),
        Event::Notification(told) => Heard::Notification(told),
        Event::Cancelled(id) => Heard::Cancelled(id),
        other => panic!("{other:?}"),
    }
}

fn update(chat: &str, update: Value) -> Heard {
    let params = json!({"sessionId": chat, "update": update});
    heard(json!({"method": "session/update", "params": params}))
}

fn state(state: Value) -> Heard {
    let mut state = state;
    state["sessionUpdate"] = json!("state_update");
    update("a", state)
}

fn running() -> Heard {
    state(json!({"state": "running"}))
}

fn words(message: &str, text: &str) -> Heard {
    let content = json!({"type": "text", "text": text});
    update(
        "a",
        json!({"sessionUpdate": "agent_message_chunk", "messageId": message, "content": content}),
    )
}

/// localixd tells of the message it took.
fn taken(message: &str) -> Heard {
    update(
        "a",
        json!({"sessionUpdate": "user_message", "messageId": message}),
    )
}

/// What came of a turn that was listened to from its beginning.
fn came(of: Vec<Heard>) -> Option<Outcome> {
    let mut turn = Turn::of("a".to_owned());
    assert_eq!(turn.listen("ours".to_owned(), [taken("ours")]), None);
    assert_eq!(turn.hear(running()), None);
    let mut last = None;
    for heard in of {
        assert_eq!(last, None, "nothing comes after the end");
        last = turn.hear(heard);
    }
    last
}

#[test]
fn an_answer_is_what_was_said_after_the_last_tool() {
    let tool = json!({"sessionUpdate": "tool_call_update", "toolCallId": "t"});
    let of = vec![
        words("m", "I look first."),
        update("a", tool),
        words("n", "Left "),
        words("n", "alone."),
        update(
            "b",
            json!({"sessionUpdate": "state_update", "state": "idle"}),
        ),
        state(json!({"state": "idle", "stopReason": "end_turn"})),
    ];
    assert_eq!(came(of), Some(Outcome::Said("Left alone.".to_owned())));
}

#[test]
fn a_message_told_whole_takes_the_place_of_its_pieces() {
    let whole = json!({"sessionUpdate": "agent_message", "messageId": "m",
        "content": [{"type": "text", "text": "Left it."}]});
    let of = vec![
        words("m", "Left"),
        words("n", " Then more."),
        update("a", whole),
        state(json!({"state": "idle"})),
    ];
    assert_eq!(
        came(of),
        Some(Outcome::Said("Left it. Then more.".to_owned()))
    );
}

#[test]
fn a_turn_that_did_not_end_by_itself_says_why() {
    let ends = [
        (json!({"stopReason": "cancelled"}), Outcome::Stopped),
        (
            json!({"stopReason": "max_tokens"}),
            Outcome::BrokeOff("max tokens".to_owned()),
        ),
        (
            json!({"stopReason": "out_of_time"}),
            Outcome::BrokeOff("out of time".to_owned()),
        ),
        (
            json!({"stopReason": "error", "error": {"code": -32603, "message": "Internal error",
                "data": {"reason": "no allowance left"}}}),
            Outcome::BrokeOff("Internal error: no allowance left".to_owned()),
        ),
    ];
    for (mut end, outcome) in ends {
        end["state"] = json!("idle");
        assert_eq!(came(vec![state(end)]), Some(outcome));
    }
}

#[test]
fn a_question_ends_the_wait_whoever_of_its_agents_asks() {
    let permit = json!({"id": 9, "method": "session/request_permission",
        "params": {"sessionId": "b", "title": "Hold a position", "options": []}});
    let form = json!({"id": 9, "method": "elicitation/create", "params": {"sessionId": "a",
        "mode": "form", "message": "How much?",
        "requestedSchema": {"type": "object", "properties": {}}}});
    for (ask, question) in [(permit, "Hold a position"), (form, "How much?")] {
        assert_eq!(
            came(vec![heard(ask)]),
            Some(Outcome::Asks(question.to_owned()))
        );
    }
}

/// An agent working through another may ask two things at once.
#[test]
fn a_question_answered_elsewhere_is_no_question_any_more() {
    let mut peer = Peer::new();
    let mut turn = Turn::of("a".to_owned());
    turn.hear(running());
    for (id, title) in [(1, "Buy"), (2, "Sell")] {
        let asks = json!({"id": id, "method": "session/request_permission",
            "params": {"sessionId": "a", "title": title, "options": []}});
        turn.hear(heard_by(&mut peer, asks));
        assert_eq!(turn.question(), Some(title));
    }
    for (id, left) in [(2, Some("Buy")), (1, None)] {
        let answered = json!({"method": "$/cancel_request", "params": {"requestId": id}});
        turn.hear(heard_by(&mut peer, answered));
        assert_eq!(turn.question(), left);
    }
    assert_eq!(turn.listen("more".to_owned(), [taken("more")]), None);
}

fn idle() -> Heard {
    state(json!({"state": "idle", "stopReason": "end_turn"}))
}

fn said(text: &str) -> Outcome {
    Outcome::Said(text.to_owned())
}

/// An agent may be done before the word that the message was taken is.
#[test]
fn a_turn_that_is_over_already_is_not_waited_for() {
    let mut turn = Turn::of("a".to_owned());
    let told = [taken("ours"), running(), words("m", "At once."), idle()];
    assert_eq!(turn.listen("ours".to_owned(), told), Some(said("At once.")));
    // It was listened to once.
    assert_eq!((turn.hear(running()), turn.hear(idle())), (None, None));
}

/// Two applications may share a conversation, and a person speaks there too.
#[test]
fn the_end_of_a_turn_before_ours_is_not_ours() {
    let mut turn = Turn::of("a".to_owned());
    let theirs = [running(), words("m", "Theirs."), idle(), taken("ours")];
    assert_eq!(turn.listen("ours".to_owned(), theirs), None);
    assert_eq!(turn.hear(running()), None);
    assert_eq!(turn.hear(words("n", "Ours.")), None);
    assert_eq!(turn.hear(idle()), Some(said("Ours.")));
}

/// Sent again under its key, it is not told of again.
#[test]
fn what_runs_when_a_message_was_taken_before_is_its_turn() {
    for (meanwhile, next) in [(vec![running()], vec![]), (vec![], vec![running()])] {
        let mut turn = Turn::of("a".to_owned());
        assert_eq!(turn.listen("ours".to_owned(), meanwhile), None);
        for heard in next {
            assert_eq!(turn.hear(heard), None);
        }
        assert_eq!(turn.hear(words("m", "Still ours.")), None);
        assert_eq!(turn.hear(idle()), Some(said("Still ours.")));
    }
}
