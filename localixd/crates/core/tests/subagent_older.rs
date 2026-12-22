//! Older history of a chat with a subagent in it (`_ai.localix/session/history`): each update that
//! is a subagent's names its session, and its state is said by the session that announced it, so a
//! client from before that name reads nothing false of the chat (D9).

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/chats.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod chats;
#[path = "sessions/children.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod children;
#[path = "sessions/rig.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod seen;
#[path = "sessions/updates.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod updates;

use children::{CHILD, chat, opened, started, step, turn};
use rig::Rig;
use serde_json::{Value, json};
use updates::state;

#[test]
fn older_history_names_the_subagent_an_update_is_of_and_nothing_on_the_chats_own() {
    let (mut rig, id) = chat();
    let during = [
        ("h-1", started(CHILD)),
        (CHILD, step("t1")),
        ("h-1", step("t2")),
    ];
    turn(&mut rig, 1, &during, &[]);
    turn(
        &mut rig,
        2,
        &[(CHILD, step("t3")), (CHILD, state("idle"))],
        &[],
    );
    turn(&mut rig, 3, &[], &[]);
    let read = |rig: &mut Rig, before: &Value| {
        let conn = rig.client();
        let params = json!({ "sessionId": id, "before": before, "turns": 1 });
        let req = rig.request(conn, "_ai.localix/session/history", params);
        Rig::answer_to(&rig.drain(conn), req).unwrap()
    };
    let of = |page: &Value| -> Vec<(String, Value)> {
        (page["updates"].as_array().unwrap().iter())
            .map(|update| {
                let kind = update["sessionUpdate"].as_str().unwrap().to_owned();
                (kind, update["_meta"]["ai.localix/session"].clone())
            })
            .collect()
    };
    let newest = opened(&mut rig, &id, 1);
    let second = read(&mut rig, &newest["older"]);
    // Its announcement is in the page before: it is said first here too, so its step has an owner.
    assert_eq!(second["updates"][0]["title"], "Dig");
    let own = Value::Null;
    let child = json!(CHILD);
    let pair = |kind: &str, of: &Value| (kind.to_owned(), of.clone());
    assert_eq!(
        of(&second),
        [
            pair("subagent_update", &own),
            pair("user_message", &own),
            pair("tool_call_update", &child),
            pair("subagent_update", &own),
            pair("agent_message", &own),
        ]
    );
    // Its state is said by the chat that announced it: a client from before `ai.localix/session`
    // would take a bare one for the chat's own.
    let ended = &second["updates"][3];
    assert_eq!(ended["sessionId"], CHILD);
    assert_eq!(ended["state"], json!({ "state": "idle" }));
    assert!(ended["_meta"]["ai.localix/place"].is_object());
    let first = read(&mut rig, &second["older"]);
    assert_eq!(
        of(&first),
        [
            pair("user_message", &own),
            pair("subagent_update", &own),
            pair("tool_call_update", &child),
            pair("tool_call_update", &own),
            pair("agent_message", &own),
        ]
    );
    // Its place in the chat stays beside.
    assert!(first["updates"][2]["_meta"]["ai.localix/place"].is_object());
}

/// No update of older history is a bare `state_update`, of a nested subagent or one whose harness
/// ended either; the state of a nested one names the session that announced it.
#[test]
fn older_history_says_a_nested_subagents_state_on_the_session_that_announced_it() {
    let (mut rig, id) = chat();
    let failed = json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "error",
        "error": { "code": -32603, "message": "it stopped" } });
    let during = [
        ("h-1", started(CHILD)),
        (CHILD, started("sub-2")),
        ("sub-2", failed),
    ];
    turn(&mut rig, 1, &during, &[]);
    turn(&mut rig, 2, &[], &[]);
    let newest = opened(&mut rig, &id, 1);
    let conn = rig.client();
    let params = json!({ "sessionId": id, "before": newest["older"], "turns": 5 });
    let req = rig.request(conn, "_ai.localix/session/history", params);
    let older = Rig::answer_to(&rig.drain(conn), req).unwrap();
    let updates = older["updates"].as_array().unwrap();
    assert!(
        updates
            .iter()
            .all(|one| one["sessionUpdate"] != "state_update")
    );
    let last = (updates.iter())
        .rfind(|one| one["sessionId"] == "sub-2")
        .unwrap();
    assert_eq!(last["state"]["stopReason"], "error");
    assert_eq!(last["state"]["error"]["message"], "it stopped");
    assert_eq!(last["_meta"]["ai.localix/session"], CHILD);
}
