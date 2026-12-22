//! A chat opened again with a subagent in it: the page says each subagent it is about before
//! anything of that subagent's (ACP v2: a child is announced before any notification bearing its
//! id), one still at work also when the page holds nothing of it, and what the chat keeps running;
//! an ended one is never said to run. Its older history is `subagent_older.rs`'s.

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

use chats::{ends, open};
use children::{CHILD, chat, opened, started, step, turn};
use rig::Rig;
use serde_json::{Value, json};
use updates::{person, state};

/// Each update: the session it is of, its kind, and the state it says.
fn told(page: &Value) -> Vec<String> {
    (page["updates"].as_array().unwrap().iter())
        .map(|note| {
            let update = &note["update"];
            let said = [&update["state"], &update["state"]["state"]];
            let state = said.iter().find_map(|state| state.as_str()).unwrap_or("");
            let of = if note["sessionId"] == CHILD {
                "child"
            } else {
                "chat"
            };
            format!("{of} {} {state}", update["sessionUpdate"].as_str().unwrap())
                .trim_end()
                .to_owned()
        })
        .collect()
}

#[test]
fn an_idle_chats_page_says_its_quiet_subagent_at_work_and_what_it_keeps_running() {
    let (mut rig, id) = chat();
    turn(
        &mut rig,
        1,
        &[("h-1", started(CHILD)), (CHILD, state("running"))],
        &[CHILD],
    );
    turn(&mut rig, 2, &[], &[CHILD]);
    let page = opened(&mut rig, &id, 1);
    let updates = page["updates"].as_array().unwrap();
    assert_eq!(updates[0]["sessionId"], id);
    assert_eq!(updates[0]["update"]["sessionId"], CHILD);
    assert_eq!(updates[0]["update"]["title"], "Dig");
    assert_eq!(
        told(&page),
        [
            "chat subagent_update",
            "child state_update running",
            "chat user_message",
            "chat agent_message",
            "chat state_update idle",
        ]
    );
    let last = updates.last().unwrap();
    assert_eq!(last["update"]["background"][0]["sessionId"], CHILD);
    // It is no update of the stream's: the page's cursor is where the live ones follow.
    assert!(
        updates
            .iter()
            .all(|note| note["_meta"].get("ai.localix/cursor").is_none())
    );
    // The mark into older history is the page's as before, and what it holds is not told twice.
    assert!(page["older"].is_string());
}

#[test]
fn a_subagent_announced_in_the_page_is_told_in_its_place_with_its_steps_after() {
    let (mut rig, id) = chat();
    let during = [
        ("h-1", started(CHILD)),
        (CHILD, step("t1")),
        (CHILD, state("idle")),
    ];
    turn(&mut rig, 1, &during, &[]);
    assert_eq!(
        told(&opened(&mut rig, &id, 3)),
        [
            "chat user_message",
            "chat subagent_update running",
            "child tool_call_update",
            "child state_update idle",
            "chat agent_message",
        ]
    );
}

#[test]
fn an_ended_subagent_is_told_only_where_the_page_holds_its_work_and_as_ended() {
    let (mut rig, id) = chat();
    turn(&mut rig, 1, &[("h-1", started(CHILD))], &[CHILD]);
    turn(
        &mut rig,
        2,
        &[(CHILD, step("t1")), (CHILD, state("idle"))],
        &[],
    );
    turn(&mut rig, 3, &[], &[]);
    assert_eq!(
        told(&opened(&mut rig, &id, 1)),
        ["chat user_message", "chat agent_message"]
    );
    let page = opened(&mut rig, &id, 2);
    let updates = page["updates"].as_array().unwrap();
    assert_eq!(updates[0]["update"]["sessionId"], CHILD);
    let child: Vec<String> = (told(&page).into_iter())
        .filter(|one| one.starts_with("child"))
        .collect();
    assert_eq!(child, ["child tool_call_update", "child state_update idle"]);
}

/// The announcement is a patch: what a later one leaves out stands, `null` clears it.
#[test]
fn an_announcement_told_again_is_what_every_one_before_it_adds_up_to() {
    let (mut rig, id) = chat();
    let more = json!({ "sessionUpdate": "subagent_update", "sessionId": CHILD,
        "description": null, "capabilities": { "cancel": {} } });
    let waits = json!({ "sessionUpdate": "subagent_update", "sessionId": CHILD,
        "state": { "state": "requires_action" } });
    turn(
        &mut rig,
        1,
        &[("h-1", started(CHILD)), ("h-1", more), ("h-1", waits)],
        &[CHILD],
    );
    turn(&mut rig, 2, &[], &[CHILD]);
    let page = opened(&mut rig, &id, 1);
    let first = &page["updates"][0]["update"];
    assert_eq!(first["title"], "Dig");
    assert_eq!(first["description"], Value::Null);
    assert_eq!(first["capabilities"], json!({ "cancel": {} }));
    let second = &page["updates"][1]["update"];
    assert_eq!(second["state"]["state"], "requires_action");
}

/// A subagent a subagent started is announced on that one's session, so both are said, the
/// parent first.
#[test]
fn a_nested_subagent_at_work_comes_after_the_one_that_started_it() {
    let (mut rig, id) = chat();
    let during = [
        ("h-1", started(CHILD)),
        (CHILD, started("sub-2")),
        (CHILD, state("idle")),
    ];
    turn(&mut rig, 1, &during, &["sub-2"]);
    turn(&mut rig, 2, &[], &["sub-2"]);
    let page = opened(&mut rig, &id, 1);
    let named: Vec<&Value> = (page["updates"].as_array().unwrap().iter())
        .filter(|note| note["update"]["sessionUpdate"] == "subagent_update")
        .map(|note| &note["update"]["sessionId"])
        .collect();
    assert_eq!(named, [CHILD, "sub-2"]);
}

#[test]
fn a_subagent_whose_harness_ended_is_told_ended_live_and_in_a_page() {
    let (mut rig, id) = chat();
    turn(&mut rig, 1, &[("h-1", started(CHILD))], &[CHILD]);
    let me = rig.client();
    let from = json!({ "type": "_ai.localix/page", "turns": 1 });
    open(&mut rig, me, &id, &from);
    rig.drain(me);
    ends(&mut rig, false);
    let got = rig.drain(me);
    let live: Vec<Value> = (Rig::updates(&got).into_iter())
        .filter(|note| note["sessionId"] == CHILD)
        .collect();
    assert_eq!(live.len(), 1);
    assert_eq!(live[0]["update"]["state"], "idle");
    assert_eq!(live[0]["update"]["stopReason"], "error");
}

#[test]
fn a_running_turns_page_ends_with_the_chats_own_state_whatever_its_subagent_said_last() {
    let (mut rig, id) = chat();
    turn(&mut rig, 1, &[("h-1", started(CHILD))], &[CHILD]);
    rig.update("h-1", &person("u2", "ask"));
    rig.update("h-1", &state("running"));
    rig.update(CHILD, &state("requires_action"));
    let page = opened(&mut rig, &id, 1);
    assert_eq!(
        told(&page),
        [
            "chat subagent_update running",
            "chat user_message",
            "child state_update requires_action",
            "chat state_update running",
        ]
    );
}
