//! A session opened with its history in the answer (`_ai.localix/page`, TERM-161): cut in one
//! step from the book and the running turn's updates, the answer first, then every update after
//! its cursor, none twice and none lost.

use serde_json::{Value, json};

use super::rig::{Got, Rig};
use super::updates::{person, said, state};

fn open_page(
    rig: &mut Rig,
    conn: localixd_core::ConnId,
    id: &str,
    from: &Value,
) -> localixd_contracts::frame::ReqId {
    let params =
        json!({ "sessionId": id, "cwd": super::rig::CWD, "mcpServers": [], "replayFrom": from });
    rig.request(conn, "session/resume", params)
}

/// The kinds of a page's updates, or of the updates sent.
fn kinds(updates: &[Value]) -> Vec<Value> {
    updates
        .iter()
        .map(|note| note["update"]["sessionUpdate"].clone())
        .collect()
}

#[test]
fn opened_mid_turn_as_a_page_the_answer_holds_the_turn_so_far_and_what_follows_comes_after_it() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a1", "working"));
    let two = rig.client();
    let req = open_page(
        &mut rig,
        two,
        &id,
        &json!({ "type": "_ai.localix/page", "turns": 1 }),
    );
    assert!(!rig.was_asked("session/resume"));
    let got = rig.drain(two);
    // The answer comes first, with no update of the history before it and no replay_complete.
    assert!(matches!(got.first(), Some(Got::Answer(first, Ok(_))) if *first == req));
    assert_eq!(Rig::updates(&got), Vec::<Value>::new());
    let answer = Rig::answer_to(&got, req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(page["from"], "newest");
    assert!(page["cursor"].is_string());
    let updates = page["updates"].as_array().unwrap();
    // The options as they are now are the answer's own: the page has no update of them.
    // What was said is history, then the turn's state as it is now.
    assert_eq!(
        kinds(updates),
        ["user_message", "agent_message", "state_update"]
    );
    assert!(answer["configOptions"].is_array());
    // What the turn says next reaches the page's client once, as a watcher's update.
    rig.update("h-1", &said("a2", "done"));
    rig.update("h-1", &state("idle"));
    let after = Rig::updates(&rig.drain(two));
    assert_eq!(kinds(&after), ["agent_message", "state_update"]);
    assert!(
        after
            .iter()
            .all(|note| note["update"]["sessionUpdate"] != "replay_complete")
    );
}

#[test]
fn a_page_after_a_cursor_the_daemon_keeps_holds_what_came_since_and_follows_it() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u1", "hello"));
    // A turn runs, so the opening asks nothing of the harness's files (`outside.rs`).
    rig.update("h-1", &state("running"));
    let two = rig.client();
    let first = open_page(
        &mut rig,
        two,
        &id,
        &json!({ "type": "_ai.localix/page", "turns": 1 }),
    );
    let got = rig.drain(two);
    let cursor = Rig::answer_to(&got, first).unwrap()["_meta"]["ai.localix/page"]["cursor"].clone();
    rig.update("h-1", &said("a1", "since"));
    rig.drain(two);
    let three = rig.client();
    let from = json!({ "type": "_ai.localix/page", "turns": 1, "after": cursor });
    let req = open_page(&mut rig, three, &id, &from);
    let got = rig.drain(three);
    let page = Rig::answer_to(&got, req).unwrap()["_meta"]["ai.localix/page"].clone();
    assert_eq!(page["from"], "after");
    assert_eq!(
        kinds(page["updates"].as_array().unwrap()),
        ["agent_message"]
    );
    assert_eq!(Rig::updates(&got), Vec::<Value>::new());
}

#[test]
fn a_page_of_an_idle_session_is_the_harness_replay_cut_and_answered_when_the_harness_answers() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &said("a1", "answer"));
    let two = rig.client();
    let req = open_page(
        &mut rig,
        two,
        &id,
        &json!({ "type": "_ai.localix/page", "turns": 1 }),
    );
    // With no turn running and no file followed, the harness replays the session; the client
    // is sent nothing until the harness answers.
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &said("a1", "answer"));
    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
    assert_eq!(rig.drain(two), Vec::<Got>::new());
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let got = rig.drain(two);
    assert!(matches!(got.first(), Some(Got::Answer(first, Ok(_))) if *first == req));
    assert_eq!(Rig::updates(&got), Vec::<Value>::new());
    let page = Rig::answer_to(&got, req).unwrap()["_meta"]["ai.localix/page"].clone();
    assert_eq!(page["from"], "newest");
    assert_eq!(
        kinds(page["updates"].as_array().unwrap()),
        ["user_message", "agent_message"]
    );
    // The next turn reaches it live, once.
    rig.update("h-1", &said("a2", "more"));
    assert_eq!(kinds(&Rig::updates(&rig.drain(two))), ["agent_message"]);
}
