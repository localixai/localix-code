//! A chat with a subagent in it, as the tests of its history tell it: what a harness says of a
//! subagent with a session of its own, a turn holding it, and the chat opened by its newest turns.

use serde_json::{Value, json};

use crate::chats::{DIR, open};
use crate::rig::Rig;
use crate::updates::{person, said, state};

pub(crate) const CHILD: &str = "sub-1";

/// `child` announced and at work.
pub(crate) fn started(child: &str) -> Value {
    json!({ "sessionUpdate": "subagent_update", "sessionId": child, "title": "Dig",
        "description": "explore", "state": { "state": "running" } })
}

pub(crate) fn step(call: &str) -> Value {
    json!({ "sessionUpdate": "tool_call_update", "toolCallId": call, "title": "ls", "status": "completed" })
}

/// The chat idle, `children` going on behind it.
pub(crate) fn idle(children: &[&str]) -> Value {
    let background: Vec<Value> = (children.iter())
        .map(|child| json!({ "type": "subagent", "sessionId": child }))
        .collect();
    json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn", "background": background })
}

/// One turn of the chat, `during` told in it, ending with `children` at work.
pub(crate) fn turn(rig: &mut Rig, n: usize, during: &[(&str, Value)], children: &[&str]) {
    rig.update("h-1", &person(&format!("u{n}"), "ask"));
    rig.update("h-1", &state("running"));
    for (session, update) in during {
        rig.update(session, update);
    }
    rig.update("h-1", &said(&format!("a{n}"), "answer"));
    rig.update("h-1", &idle(children));
}

/// A chat whose harness's files the daemon follows, so its history is told from memory.
pub(crate) fn chat() -> (Rig, String) {
    let mut rig = Rig::following(Some(DIR));
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    (rig, id)
}

/// The newest `turns` turns of the chat, as a client just come opens it.
pub(crate) fn opened(rig: &mut Rig, id: &str, turns: usize) -> Value {
    let conn = rig.client();
    let from = json!({ "type": "_ai.localix/page", "turns": turns });
    let req = open(rig, conn, id, &from);
    Rig::answer_to(&rig.drain(conn), req).unwrap()["_meta"]["ai.localix/page"].clone()
}
