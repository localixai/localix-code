//! A new chat starts at once: showing one (`session/options` for a new session) has its harness
//! make a spare session in that folder, the client's `session/new` there takes it with no wait on
//! the harness and the next spare is asked for; a spare keeps its process from the idle stop, one
//! per harness, let go for another folder. A harness that cannot say what a session offers is
//! learned before any session by a trial `session/new`. The core in process, the harness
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

use kit::{HOME, PERSON, asking, boot, ended, groups, learning, offered, started, strings};
use localixd_contracts::frame::Inbound;
use localixd_core::{ConnId, Core, Input};
use rig::{CWD, Rig};
use serde_json::{Value, json};

/// A rig whose one harness `fake` was learned (by `session/options`) and stopped: what follows
/// is a client's.
fn learned() -> Rig {
    let mut rig = learning(&["fake"], true);
    rig.harness_caps = json!({ "session": { "options": {}, "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["m1"]));
    ended(&mut rig, "fake");
    rig
}

/// A client shows a new chat in `cwd`: its options answered, and the spare asked for returned.
fn shown(rig: &mut Rig, me: ConnId, cwd: &str) -> rig::Asked {
    let req = rig.request(me, "session/options", json!({ "cwd": cwd }));
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    rig.take("session/new")
}

/// The harness made `asked` as a session `theirs`.
fn made(rig: &mut Rig, asked: &rig::Asked, theirs: &str) {
    let mut answer = offered(&["m1"]);
    answer["sessionId"] = json!(theirs);
    rig.answer(asked, answer);
}

#[test]
fn a_new_chat_shown_has_a_spare_made_that_its_session_new_takes_at_once() {
    let mut rig = learned();
    let me = rig.client();
    let spare = shown(&mut rig, me, CWD);
    assert_eq!(spare.params, json!({ "cwd": CWD, "mcpServers": [] }));
    made(&mut rig, &spare, "spare-1");
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    assert!(
        answer["sessionId"].is_string(),
        "the client has its session"
    );
    // The harness was asked only for the next spare.
    let next = rig.take("session/new");
    assert_eq!(next.params, json!({ "cwd": CWD, "mcpServers": [] }));
    assert!(!rig.was_asked("session/new"));
    // A prompt to it reaches the spare the harness made.
    let id = answer["sessionId"].as_str().unwrap().to_owned();
    let _turn = rig.request(
        me,
        "session/prompt",
        json!({ "sessionId": id, "prompt": [] }),
    );
    let prompt = rig.take("session/prompt");
    assert_eq!(prompt.params["sessionId"], "spare-1");
}

#[test]
fn a_session_with_mcp_servers_or_before_the_spare_is_made_asks_the_harness() {
    let mut rig = learned();
    let me = rig.client();
    let spare = shown(&mut rig, me, CWD);
    let _req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    assert_eq!(
        asking(&rig, "session/new"),
        1,
        "the spare not made yet: asked anew"
    );
    made(&mut rig, &spare, "spare-1");
    let own = rig.take("session/new");
    made(&mut rig, &own, "own-1");
    let mcp =
        json!([{ "type": "http", "name": "x", "url": "https://mcp.example.com/", "headers": [] }]);
    let _req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": mcp }));
    let asked = rig.take("session/new");
    assert_eq!(
        asked.params["mcpServers"][0]["name"], "x",
        "a spare has none: asked anew"
    );
}

#[test]
fn a_spare_keeps_its_process_and_one_in_another_folder_lets_the_old_go() {
    let mut rig = learned();
    let me = rig.client();
    let spare = shown(&mut rig, me, CWD);
    made(&mut rig, &spare, "spare-1");
    let stops = rig.stops;
    rig.now += localixd_core::harnesses::IDLE_MS * 2;
    rig.feed(Input::Due);
    assert_eq!(rig.stops, stops, "held by its spare, never stopped idle");
    let other = shown(&mut rig, me, HOME);
    assert_eq!(other.params["cwd"], HOME);
    let closed = rig.take("session/close");
    assert_eq!(closed.params, json!({ "sessionId": "spare-1" }));
    // The same folder again keeps the one it has.
    made(&mut rig, &other, "spare-2");
    let req = rig.request(me, "session/options", json!({ "cwd": HOME }));
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    assert!(!rig.was_asked("session/new"));
}

#[test]
fn no_spare_is_made_in_the_persons_home() {
    let mut rig = learned();
    let me = rig.client();
    let req = rig.request(me, "session/options", json!({ "cwd": PERSON }));
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    assert!(
        !rig.was_asked("session/new"),
        "a home holds no project: nothing made ahead"
    );
}

#[test]
fn a_spare_ends_with_its_process() {
    let mut rig = learned();
    let me = rig.client();
    let spare = shown(&mut rig, me, CWD);
    made(&mut rig, &spare, "spare-1");
    ended(&mut rig, "fake");
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    let asked = rig.take("session/new");
    made(&mut rig, &asked, "fresh-1");
    assert!(
        Rig::answer_to(&rig.drain(me), req).is_ok(),
        "made by the harness anew"
    );
}

#[test]
fn a_harness_that_cannot_say_is_asked_by_a_trial_session_whose_models_every_picker_offers() {
    let mut rig = learning(&["fake", "codex"], false);
    started(&mut rig);
    assert!(!rig.was_asked("session/options"));
    assert_eq!(asking(&rig, "session/new"), 2, "a trial each, in the home");
    let fake = rig.take("session/new");
    assert_eq!(fake.params, json!({ "cwd": HOME, "mcpServers": [] }));
    let codex = rig.take("session/new");
    let mut made = offered(&["m1"]);
    made["sessionId"] = json!("trial-1");
    rig.answer(&fake, made);
    rig.answer(&codex, offered(&["c1"]));
    assert_eq!(
        rig.stops, 2,
        "each started only to learn, stopped: its trial ends with it"
    );
    assert!(!rig.was_asked("session/close"), "nothing left to close");
    ended(&mut rig, "fake");
    ended(&mut rig, "codex");
    let me = rig.client();
    assert_eq!(
        groups(&mut rig, me, &Value::Null),
        [
            ("fake".to_owned(), strings(&["fake/m1"])),
            ("codex".to_owned(), strings(&["codex/c1"])),
        ]
    );
    // The new chat has a spare made in its folder; a later check starts nothing to learn.
    let spare = rig.take("session/new");
    assert_eq!(spare.params["cwd"], CWD);
    let spawned = rig.spawned.len();
    started(&mut rig);
    assert!(!rig.was_asked("session/new"), "learned: not tried again");
    assert_eq!(rig.spawned.len(), spawned);
}

#[test]
fn a_trial_whose_process_a_client_warmed_meanwhile_closes_its_session() {
    let mut rig = learning(&["fake"], false);
    rig.harness_caps = json!({ "session": { "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    let trial = rig.take("session/new");
    let me = rig.client();
    let _req = rig.request(me, "session/options", json!({ "cwd": CWD }));
    let mut made = offered(&["m1"]);
    made["sessionId"] = json!("trial-1");
    rig.answer(&trial, made);
    assert_eq!(rig.stops, 0, "the warmed one waits for its chat");
    let closed = rig.take("session/close");
    assert_eq!(closed.params, json!({ "sessionId": "trial-1" }));
}

#[test]
fn a_trial_that_teaches_nothing_is_not_started_again_this_run_or_the_next() {
    let mut rig = learning(&["fake", "codex"], false);
    started(&mut rig);
    let fake = rig.take("session/new");
    let codex = rig.take("session/new");
    rig.answer(&fake, json!({ "sessionId": "trial-1" }));
    rig.feed(Input::from_harness(
        codex.conn,
        Inbound::Answer {
            ask: codex.ask,
            result: Err(localixd_contracts::acp::Error::internal_error()),
        },
    ));
    assert_eq!(rig.stops, 2);
    ended(&mut rig, "fake");
    ended(&mut rig, "codex");
    started(&mut rig);
    assert_eq!(rig.spawned.len(), 2, "not tried again at the same version");
    let kept = rig
        .facts
        .values()
        .filter_map(|facts| facts.unlearned.as_ref());
    assert_eq!(kept.count(), 2, "kept at its launch in the facts");
    let mut again = rig.restarted();
    again.core = Core::new(boot(&again, Some(HOME)));
    started(&mut again);
    assert!(
        again.spawned.is_empty(),
        "the next run starts none to learn"
    );
    // Another command is another launch: learned again.
    let mut moved = again.restarted();
    moved.harnesses[1].launch.as_mut().unwrap().argv = vec!["codex2".into()];
    moved.core = Core::new(boot(&moved, Some(HOME)));
    started(&mut moved);
    assert_eq!(moved.spawned.values().collect::<Vec<_>>(), ["codex"]);
}
