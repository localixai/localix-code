//! What a harness offers is asked again as a person looks at it (`sessions/fresh.rs`), and a
//! process its harness was upgraded past gives way (`harnesses/superseded.rs`): a model picker
//! opened asks every harness that runs, and starts one whose word is old; new models reach every
//! client; a session or a spare made before them does not bring the old list back; an upgraded
//! agent runs its new build once no turn works in the old one. The core in process, the harness
//! answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "learned/kit.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod kit;
#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;

use kit::{HOME, asking, boot, check, groups, learning, offered, started, strings};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::Inbound;
use localixd_core::{ConnId, Core, Ended, HarnessEvent, Input};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

const MINUTE: u64 = 60_000;

/// The process started last ends, as one the daemon stopped does.
fn ended(rig: &mut Rig) {
    let ended = Ended {
        code: Some(0),
        signal: None,
        stopped: true,
    };
    let conn = rig.harness.unwrap();
    rig.feed(Input::Harness(conn, HarnessEvent::Ended(ended)));
}

/// A rig whose harness `fake`, of the build `1`, was learned to offer `old`, and stopped.
fn known() -> Rig {
    let mut rig = learning(&["fake"], true);
    rig.harnesses[0].checked.build = Some("1".to_owned());
    rig.harness_caps = json!({ "session": { "options": {}, "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["old"]));
    ended(&mut rig);
    rig
}

/// A client shows a new chat in the default harness, which answers `models`: its process runs
/// from now, with a spare made of the same models.
fn drafted(rig: &mut Rig, me: ConnId, models: &[&str]) {
    let _groups = groups(rig, me, &offered(models));
    let spare = rig.take("session/new");
    let mut made = offered(models);
    made["sessionId"] = json!("spare");
    rig.answer(&spare, made);
}

/// A chat begun in `me` from the spare `drafted` had made, its id; the harness makes the next.
fn chat(rig: &mut Rig, me: ConnId) -> String {
    let params = json!({ "cwd": CWD, "mcpServers": [] });
    let req = rig.request(me, "session/new", params);
    let next = rig.take("session/new");
    let mut made = offered(&["old"]);
    made["sessionId"] = json!("next");
    rig.answer(&next, made);
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    answer["sessionId"].as_str().unwrap().to_owned()
}

/// A model picker opens in `me`: the client asks for the harnesses checked again.
fn opens(rig: &mut Rig, me: ConnId) {
    let params = json!({});
    let _checked = rig.request(me, "_ai.localix/harnesses/refresh", params);
}

/// The ids each `harnesses/changed` told `me` since it was last read.
fn told(rig: &mut Rig, me: ConnId) -> Vec<Value> {
    (rig.drain(me).into_iter())
        .filter_map(|got| match got {
            Got::Note("_ai.localix/harnesses/changed", params) => Some(params["changed"].clone()),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
        .collect()
}

/// The harness was upgraded in place: the next check finds another build of the same version.
fn upgraded(rig: &mut Rig, build: &str) {
    rig.harnesses[0].checked.build = Some(build.to_owned());
    check(rig, Input::Started { path: Vec::new() });
}

#[test]
fn a_picker_opened_asks_the_harness_that_runs_and_new_models_reach_every_client() {
    let mut rig = known();
    let (me, other) = (rig.client(), rig.client());
    drafted(&mut rig, me, &["old"]);
    rig.now = MINUTE;
    opens(&mut rig, me);
    let asked = rig.take("session/options");
    assert_eq!(
        asked.params,
        json!({ "cwd": HOME }),
        "in the daemon's own folder"
    );
    rig.answer(&asked, offered(&["new", "old"]));
    assert_eq!(told(&mut rig, me), [json!(["fake"])]);
    assert_eq!(told(&mut rig, other), [json!(["fake"])]);
    assert_eq!(rig.spawned.len(), 2, "no process started for it");
}

/// As it was on 2026-12-21: a client read its picker, the harness offered a new model a moment
/// later, and the spare taught the daemon of it. The daemon knew and the client did not.
#[test]
fn models_the_daemon_learned_from_a_spare_still_reach_a_client_that_read_before() {
    let mut rig = known();
    let me = rig.client();
    let _groups = groups(&mut rig, me, &offered(&["old"]));
    let spare = rig.take("session/new");
    let mut made = offered(&["new", "old"]);
    made["sessionId"] = json!("spare");
    rig.answer(&spare, made);
    assert_eq!(told(&mut rig, me), Vec::<Value>::new());
    rig.now = MINUTE;
    opens(&mut rig, me);
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["new", "old"]));
    assert_eq!(told(&mut rig, me), [json!(["fake"])]);
}

#[test]
fn a_picker_opened_again_at_once_or_with_the_same_models_says_nothing() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    rig.now = MINUTE;
    opens(&mut rig, me);
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["old"]));
    assert_eq!(told(&mut rig, me), Vec::<Value>::new(), "the same models");
    rig.now += 1_000;
    opens(&mut rig, me);
    assert!(!rig.was_asked("session/options"), "asked a second ago");
}

#[test]
fn a_harness_that_does_not_run_is_started_for_a_picker_only_when_its_word_is_old() {
    let mut rig = known();
    let me = rig.client();
    rig.now = 9 * MINUTE;
    opens(&mut rig, me);
    assert_eq!(rig.spawned.len(), 1, "nine minutes old: as it was");
    rig.now = 10 * MINUTE;
    opens(&mut rig, me);
    let asked = rig.take("session/options");
    let stops = rig.stops;
    rig.answer(&asked, offered(&["new"]));
    assert_eq!(told(&mut rig, me), [json!(["fake"])]);
    assert_eq!(rig.stops, stops + 1, "started only to ask: stopped after");
}

#[test]
fn a_harness_only_a_trial_session_can_ask_is_not_asked_at_every_picker() {
    let mut rig = learning(&["fake"], false);
    started(&mut rig);
    let trial = rig.take("session/new");
    let mut made = offered(&["old"]);
    made["sessionId"] = json!("trial");
    rig.answer(&trial, made);
    ended(&mut rig);
    let me = rig.client();
    // A new chat shown has it running, with a spare.
    let _groups = groups(&mut rig, me, &Value::Null);
    let _spare = rig.take("session/new");
    rig.now = MINUTE;
    opens(&mut rig, me);
    assert!(!rig.was_asked("session/new"));
    rig.now = 11 * MINUTE;
    opens(&mut rig, me);
    assert!(rig.was_asked("session/new"));
}

#[test]
fn what_an_older_session_says_does_not_bring_the_old_models_back() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    let session = chat(&mut rig, me);
    rig.now = MINUTE;
    let new = groups(&mut rig, me, &offered(&["new", "old"]));
    assert_eq!(new[0].1, strings(&["fake/new", "fake/old"]));
    // The session began before the new model: it says its own list as its model is set.
    let set = json!({ "sessionId": session, "configId": "model", "type": "id",
        "value": "fake/old" });
    let _set = rig.request(me, "session/set_config_option", set);
    let asked = rig.take("session/set_config_option");
    rig.answer(&asked, offered(&["old"]));
    let facts = rig.facts.values().next().unwrap();
    let kept = serde_json::to_value(&facts.options).unwrap();
    assert_eq!(kept[0]["options"][0]["value"], "new");
}

#[test]
fn a_spare_of_older_models_is_let_go_and_the_next_chat_starts_with_the_new_ones() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    rig.now = MINUTE;
    let _groups = groups(&mut rig, me, &offered(&["new", "old"]));
    let closed = rig.take("session/close");
    assert_eq!(closed.params["sessionId"], "spare");
    assert_eq!(asking(&rig, "session/new"), 1, "another spare is made");
}

#[test]
fn an_upgraded_agent_gives_way_though_a_chat_is_watched_and_a_spare_kept() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    let _watched = chat(&mut rig, me);
    let stops = rig.stops;
    // The machine's next check finds the same build: nothing gives way.
    started(&mut rig);
    assert_eq!(rig.stops, stops);
    upgraded(&mut rig, "2");
    assert_eq!(rig.stops, stops + 1, "the old build is stopped");
    assert!(rig.logs.iter().any(|log| log.event == "harness.replaced"));
    ended(&mut rig);
    // What the new build offers is learned at once, and told.
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["new"]));
    assert!(told(&mut rig, me).contains(&json!(["fake"])));
}

#[test]
fn an_upgraded_agent_waits_for_the_turn_of_the_old_one() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    let session = chat(&mut rig, me);
    let prompt = json!({ "sessionId": session, "prompt": [] });
    let _turn = rig.request(me, "session/prompt", prompt);
    let turn = rig.take("session/prompt");
    let stops = rig.stops;
    upgraded(&mut rig, "2");
    assert_eq!(rig.stops, stops, "never in the middle of a turn (D6)");
    rig.answer(&turn, json!({ "messageId": "m" }));
    assert_eq!(rig.stops, stops);
    rig.update(
        "spare",
        &json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" }),
    );
    assert_eq!(rig.stops, stops + 1, "the turn ended");
}

/// A chat stays on the screen as its agent's old process gives way: a model picked in it opens
/// it in the new process first, as a prompt would, and is set there.
#[test]
fn a_model_picked_in_a_chat_whose_process_gave_way_opens_it_again_and_is_set() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    let session = chat(&mut rig, me);
    upgraded(&mut rig, "2");
    ended(&mut rig);
    let learned = rig.take("session/options");
    rig.answer(&learned, offered(&["new", "old"]));
    let set = json!({ "sessionId": session, "configId": "model", "type": "id",
        "value": "fake/new" });
    let set = rig.request(me, "session/set_config_option", set);
    assert!(
        !rig.was_asked("session/set_config_option"),
        "not before the session is open there"
    );
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["sessionId"], "spare");
    rig.answer(&resumed, offered(&["new", "old"]));
    let asked = rig.take("session/set_config_option");
    assert_eq!(asked.params["value"], "new");
    rig.answer(&asked, offered(&["new", "old"]));
    assert!(Rig::answer_to(&rig.drain(me), set).is_ok());
}

/// The session cannot be opened in the new process: the pick is answered with why, not left.
#[test]
fn a_model_picked_in_a_chat_that_does_not_open_again_is_answered() {
    let mut rig = known();
    let me = rig.client();
    drafted(&mut rig, me, &["old"]);
    let session = chat(&mut rig, me);
    let prompt = json!({ "sessionId": session, "prompt": [] });
    let _turn = rig.request(me, "session/prompt", prompt);
    let turn = rig.take("session/prompt");
    rig.answer(&turn, json!({ "messageId": "m" }));
    rig.update(
        "spare",
        &json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" }),
    );
    upgraded(&mut rig, "2");
    ended(&mut rig);
    let set = json!({ "sessionId": session, "configId": "model", "type": "id", "value": "old" });
    let set = rig.request(me, "session/set_config_option", set);
    let resumed = rig.take("session/resume");
    rig.feed(Input::from_harness(
        resumed.conn,
        Inbound::Answer {
            ask: resumed.ask,
            result: Err(Error::internal_error()),
        },
    ));
    assert!(Rig::answer_to(&rig.drain(me), set).is_err());
    assert!(!rig.was_asked("session/set_config_option"));
}
