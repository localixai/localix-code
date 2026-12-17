//! Each harness that can run here is learned before any session: a check of the machine starts
//! it and asks it once in the person's home what a new session would offer (`session/options`
//! when it advertises it, else a trial `session/new`), so every picker lists its models before it
//! ever ran a session. Two are learned at once; a process started only to learn is stopped as its
//! learning ends, unless a client warmed it meanwhile, and then a trial's session is closed. A
//! trial that teaches nothing is kept so at its launch; one learned at its version is not asked
//! again, this run or the next; a session with no turn yet is told the picker filled in. A harness
//! taken away while it is learned is stopped and forgotten at once. The core in process, the
//! harness answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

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

#[path = "learned/kit.rs"]
mod kit;
#[path = "learned/path.rs"]
mod path;

use kit::{HOME, asking, boot, ended, groups, learning, offered, picked, started, strings};
use localixd_contracts::frame::{AskId, Inbound, ReqId};
use localixd_contracts::time::Now;
use localixd_core::{Core, Effect, Input, ReadAnswer, ReadCall};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

#[test]
fn every_harness_is_asked_once_in_the_home_two_at_once_and_a_new_chat_offers_its_models() {
    let mut rig = learning(&["fake", "codex"], true);
    started(&mut rig);
    // Two at once, each in the home, making no session.
    assert_eq!(asking(&rig, "session/options"), 2);
    let first = rig.take("session/options");
    assert_eq!(first.params, json!({ "cwd": HOME }));
    let second = rig.take("session/options");
    rig.answer(&first, offered(&["m1", "m2"]));
    rig.answer(&second, offered(&["c1"]));
    assert!(!rig.was_asked("session/new"));
    assert_eq!(rig.spawned.len(), 2);
    assert_eq!(
        rig.stops, 2,
        "each process started only to learn is stopped"
    );
    ended(&mut rig, "fake");
    ended(&mut rig, "codex");
    let me = rig.client();
    assert_eq!(
        groups(&mut rig, me, &offered(&["m1", "m2"])),
        [
            ("fake".to_owned(), strings(&["fake/m1", "fake/m2"])),
            ("codex".to_owned(), strings(&["codex/c1"])),
        ]
    );
    // Learned at its version: a later check asks nothing, nor does the next run.
    let spawned = rig.spawned.len();
    started(&mut rig);
    assert!(!rig.was_asked("session/options"));
    assert_eq!(rig.spawned.len(), spawned, "nothing started to learn again");
    assert!(
        rig.facts
            .values()
            .all(|facts| facts.options_at.as_deref() == Some("0"))
    );
    let mut again = rig.restarted();
    again.harness_caps = json!({ "session": { "options": {} } });
    again.core = Core::new(boot(&again, Some(HOME)));
    started(&mut again);
    assert!(!again.was_asked("session/options"), "known from the facts");
    assert!(again.spawned.is_empty(), "nothing started to learn");
}

#[test]
fn a_third_harness_waits_for_one_of_the_two_learned_now() {
    let mut rig = learning(&["fake", "codex", "third"], true);
    started(&mut rig);
    assert_eq!(asking(&rig, "session/options"), 2);
    assert_eq!(rig.spawned.len(), 2, "the third not started yet");
    let first = rig.take("session/options");
    rig.answer(&first, offered(&["m1"]));
    assert_eq!(asking(&rig, "session/options"), 2, "the third asked now");
    assert_eq!(rig.spawned.len(), 3);
}

#[test]
fn a_process_a_client_warmed_meanwhile_stays_for_its_chat() {
    let mut rig = learning(&["fake", "codex"], true);
    started(&mut rig);
    let fake = rig.take("session/options");
    let codex = rig.take("session/options");
    // A client shows a new chat in the default harness while it is learned.
    let me = rig.client();
    let req = rig.request(me, "session/options", json!({ "cwd": CWD }));
    rig.answer(&fake, offered(&["m1"]));
    rig.answer(&codex, offered(&["c1"]));
    assert_eq!(rig.stops, 1, "only the one learning alone uses is stopped");
    let theirs = rig.take("session/options");
    rig.answer(&theirs, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    assert_eq!(rig.stops, 1, "the warmed one waits for its chat");
}

#[test]
fn a_harness_that_refuses_is_tried_again_only_at_another_version() {
    let mut rig = learning(&["fake"], true);
    started(&mut rig);
    let asked = rig.take("session/options");
    rig.feed(Input::from_harness(
        asked.conn,
        Inbound::Answer {
            ask: asked.ask,
            result: Err(localixd_contracts::acp::Error::internal_error()),
        },
    ));
    assert_eq!(rig.stops, 1);
    ended(&mut rig, "fake");
    started(&mut rig);
    assert!(!rig.was_asked("session/options"));
    assert_eq!(rig.spawned.len(), 1);
}

#[test]
fn a_new_chat_with_no_turn_hears_its_picker_fill_in() {
    let mut rig = learning(&["fake", "codex"], true);
    let me = rig.client();
    rig.new_session(me, "h-1");
    rig.drain(me);
    started(&mut rig);
    // The session's own harness told its options as it made the session: only the other is asked.
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["c1", "c2"]));
    assert!(!rig.was_asked("session/options"));
    let updates: Vec<Value> = (rig.drain(me).into_iter())
        .filter_map(|got| {
            if let Got::Note("session/update", params) = got
                && params["update"]["sessionUpdate"] == "config_option_update"
            {
                Some(params["update"]["configOptions"][0].clone())
            } else {
                None
            }
        })
        .collect();
    let last = updates.last().unwrap();
    assert_eq!(
        picked(last)[1],
        ("codex".to_owned(), strings(&["codex/c1", "codex/c2"]))
    );
    assert_eq!(
        rig.stops, 1,
        "the session's harness keeps running; codex is stopped"
    );
}

#[test]
fn harnesses_that_never_answer_are_stopped_at_their_deadline_and_the_next_is_learned() {
    let mut rig = learning(&["fake", "codex", "third"], true);
    started(&mut rig);
    let _silent = rig.take("session/options");
    let _silent_too = rig.take("session/options");
    rig.now = 119_999;
    rig.feed(Input::Due);
    assert_eq!(rig.stops, 0, "not before the deadline");
    rig.now = 120_000;
    rig.feed(Input::Due);
    assert_eq!(rig.stops, 2);
    let asked = rig.take("session/options");
    assert_eq!(
        rig.spawned.get(&asked.conn).map(String::as_str),
        Some("third")
    );
    // The stopped ones end, failing what was asked of them: nothing more happens.
    ended(&mut rig, "fake");
    ended(&mut rig, "codex");
    assert_eq!(rig.spawned.len(), 3);
}

/// "the daemon's own folder is nobody's" (S2): a trial session the harness made in the folder it
/// learns in, listed by the harness beside a person's session, never reaches a client's list.
#[test]
fn a_trial_session_in_the_learning_folder_is_never_listed() {
    let mut rig = Rig::new();
    rig.core = Core::new(boot(&rig, Some(HOME)));
    let me = rig.client();
    let first = rig.request(me, "session/list", json!({}));
    let asked = rig.take("session/list");
    let page = json!({ "sessions": [
        { "sessionId": "trial", "cwd": HOME, "updatedAt": "2026-12-12T00:00:01Z" },
        { "sessionId": "theirs", "cwd": CWD, "updatedAt": "2026-12-12T00:00:00Z" },
    ] });
    rig.answer(&asked, page);
    rig.drain(me);
    let _ = first;
    let again = rig.request(me, "session/list", json!({}));
    let listed = Rig::answer_to(&rig.drain(me), again).unwrap();
    let cwds: Vec<&str> = listed["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|session| session["cwd"].as_str().unwrap())
        .collect();
    assert_eq!(cwds, vec![CWD], "listed: {listed}");
}

/// Steps the core with `input` by hand, nothing answered: its effects, its stops counted.
fn step(rig: &mut Rig, input: Input) -> Vec<Effect> {
    let effects: Vec<Effect> = rig.core.on(Now::from_millis(rig.now), input).collect();
    rig.stops += (effects.iter())
        .filter(|effect| matches!(effect, Effect::Stop(_)))
        .count();
    effects
}

/// The read among `effects` that `pick` takes.
fn read_of(effects: Vec<Effect>, pick: fn(&ReadCall) -> bool) -> AskId {
    let asked = effects.into_iter().find_map(|effect| {
        let Effect::Read(ask, call) = effect else {
            return None;
        };
        pick(&call).then_some(ask)
    });
    asked.unwrap()
}

fn harnesses_read(call: &ReadCall) -> bool {
    matches!(call, ReadCall::Harnesses { .. })
}

/// Taken away while its learning starts it (its `initialize` not answered yet, as on a slow
/// machine): the process learning alone started is stopped, so the check after the change
/// forgets the harness and the caller's list no longer has it, before the process has ended.
#[test]
fn a_harness_taken_away_while_it_is_learned_is_stopped_and_forgotten() {
    let mut rig = learning(&["fake", "codex"], true);
    let check = read_of(
        step(&mut rig, Input::Started { path: Vec::new() }),
        harnesses_read,
    );
    let found = ReadAnswer::Harnesses(Ok(rig.harnesses.clone()));
    let spawned = step(&mut rig, Input::Read(check, found));
    let codex = (spawned.iter()).find_map(|effect| {
        let Effect::Spawn(spawn) = effect else {
            return None;
        };
        (spawn.harness.as_str() == "codex").then_some(spawn.conn)
    });
    let me = rig.client();
    let req = ReqId::new(99);
    let remove = Inbound::Request {
        req,
        method: "_ai.localix/harnesses/remove".to_owned(),
        params: json!({ "id": "codex" }),
    };
    let change = read_of(step(&mut rig, Input::from_client(me, remove)), |call| {
        matches!(call, ReadCall::HarnessChange(_))
    });
    let made = Input::Read(change, ReadAnswer::HarnessChanged(Ok(Vec::new())));
    let check = read_of(step(&mut rig, made), harnesses_read);
    assert_eq!(
        rig.stops, 1,
        "the process learning alone started is stopped"
    );
    let left: Vec<_> = (rig.harnesses.iter())
        .filter(|entry| entry.summary.id.as_str() == "fake")
        .cloned()
        .collect();
    rig.feed(Input::Read(check, ReadAnswer::Harnesses(Ok(left))));
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    let listed: Vec<&str> = (answer["harnesses"].as_array().unwrap().iter())
        .map(|harness| harness["id"].as_str().unwrap())
        .collect();
    assert_eq!(listed, ["fake"], "answered: {answer}");
    assert_eq!(answer["changed"], json!(["codex"]));
    // Its stopped process ends after it was forgotten: nothing more is stopped.
    let ended = localixd_core::Ended {
        code: Some(0),
        signal: None,
        stopped: true,
    };
    let ended = localixd_core::HarnessEvent::Ended(ended);
    rig.feed(Input::Harness(codex.unwrap(), ended));
    assert_eq!(rig.stops, 1);
}
