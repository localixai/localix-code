//! A harness process's life as clients see it: `session/options` for a new chat starts the harness
//! once, without waiting for it, so the `session/new` that follows finds it running; a harness
//! that cannot start leaves the options answered; a device that may not start a session there
//! starts nothing. A process nothing holds is stopped at its idle moment, never while a turn
//! runs, and a session of it opens again in a new process (D6). A daemon whose program was replaced
//! waits for the turns and the terminals' programs, and runs again unless it is stopped. The core in process, the harness
//! answered by the test.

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

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::ids::TerminalId;
use localixd_core::harnesses::{ASK_MS, IDLE_MS};
use localixd_core::terminals::{Marks, Shell};
use localixd_core::{
    ConnId, Ended, HarnessEntry, HarnessEvent, Input, Launch, Restart, TerminalEvent,
};
use rig::{CWD, Rig};
use serde_json::{Value, json};

/// `session/options` for a new session in the rig's folder, in `harness` when named.
fn options(rig: &mut Rig, me: ConnId, harness: Option<&str>) -> Result<Value, i32> {
    let mut ask = json!({ "cwd": CWD });
    if let Some(harness) = harness {
        ask["_meta"] = json!({ "ai.localix/harness": { "id": harness } });
    }
    let req = rig.request(me, "session/options", ask);
    Rig::answer_to(&rig.drain(me), req)
}

/// The clock moves to `at` and what is due there comes due.
fn at(rig: &mut Rig, at: u64) {
    rig.now = at;
    rig.feed(Input::Due);
}

#[test]
fn options_for_a_new_chat_start_the_harness_once_and_the_new_session_finds_it_running() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert!(options(&mut rig, me, None).is_ok());
    assert_eq!(rig.spawned.len(), 1, "started by the options");
    assert!(options(&mut rig, me, None).is_ok());
    assert_eq!(rig.spawned.len(), 1, "not started again while it runs");
    assert!(
        !rig.was_asked("session/options"),
        "answered from what is learned"
    );
    let warmed = rig.harness.unwrap();
    rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    assert_eq!(rig.take("session/new").conn, warmed);
    assert_eq!(rig.spawned.len(), 1);
}

#[test]
fn a_harness_that_cannot_start_leaves_the_options_answered() {
    let missing = HarnessEntry {
        summary: HarnessSummary {
            id: "gone".to_owned().try_into().unwrap(),
            name: "Gone".to_owned(),
            description: None,
            icon: None,
            state: HarnessStateKind::Missing.into(),
            source: Some(HarnessSource::Config.into()),
        },
        launch: None,
        sessions_dir: None,
        checked: localixd_core::Checked::default(),
    };
    let fake = Rig::new().harnesses.remove(0);
    let mut rig = Rig::booted(vec![fake, missing], BTreeMap::new());
    let me = rig.client();
    assert!(options(&mut rig, me, Some("gone")).is_ok());
    assert!(rig.spawned.is_empty(), "nothing could start");
}

#[test]
fn a_device_that_may_not_start_a_session_there_starts_no_harness() {
    let mut rig = Rig::new();
    let mut grant = serde_json::to_value(DeviceGrant::owner()).unwrap();
    grant["decisions"]["sessions.start"] = json!("deny");
    let me = rig.client_with(serde_json::from_value(grant).unwrap());
    assert_eq!(options(&mut rig, me, None), Err(-32003));
    assert!(
        rig.spawned.is_empty(),
        "the gate refused before anything started"
    );
}

#[test]
fn a_harness_nothing_holds_stops_at_its_moment_never_during_a_turn_and_opens_again() {
    let mut rig = Rig::new();
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    let first = rig.harness.unwrap();
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    rig.request(me, "session/prompt", prompt);
    let asked = rig.take("session/prompt");
    rig.answer(&asked, json!({ "messageId": "m-1" }));
    rig.close(me);
    at(&mut rig, 3 * IDLE_MS);
    assert_eq!(rig.stops, 0, "a turn runs with nobody watching (D6)");
    let ended =
        json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" });
    rig.update("h-1", &ended);
    if rig.was_asked("session/close") {
        let close = rig.take("session/close");
        rig.answer(&close, json!({}));
    }
    let free = rig.now;
    at(&mut rig, free + IDLE_MS - 1);
    assert_eq!(rig.stops, 0, "not before its moment");
    at(&mut rig, free + IDLE_MS);
    assert_eq!(
        rig.stops, 1,
        "stopped once nothing held it for its idle time"
    );
    let gone = Ended {
        code: None,
        signal: Some(15),
        stopped: true,
    };
    rig.feed(Input::Harness(first, HarnessEvent::Ended(gone)));
    let them = rig.client();
    rig.request(
        them,
        "session/resume",
        json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] }),
    );
    assert_eq!(
        rig.spawned.len(),
        2,
        "the session opens again in a new process"
    );
    assert_ne!(rig.harness.unwrap(), first);
}

#[test]
fn non_turn_harness_ask_times_out_and_withdraws_after_ask_ms() {
    let mut rig = Rig::new();
    let me = rig.client();
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    let asked = rig.take("session/new");
    at(&mut rig, ASK_MS);
    assert_eq!(Rig::answer_to(&rig.drain(me), req), Err(-32603));
    assert!(
        rig.notified.iter().any(|(method, params)| {
            *method == "$/cancel_request" && params["requestId"] == asked.ask.get()
        }),
        "timed out ask is withdrawn on the harness: {:?}",
        rig.notified
    );
}

#[test]
fn harness_crash_clears_background_work_and_unblocks_retire() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    let first = rig.harness.unwrap();
    rig.update(
        "h-1",
        &json!({
            "sessionUpdate": "state_update",
            "state": "idle",
            "background": [{ "id": "bg-1", "title": "indexing" }]
        }),
    );
    assert!(rig.core.sessions().turning());
    rig.feed(Input::Retire);
    assert!(!rig.exited, "retire waits while background work runs");
    rig.feed(Input::Harness(
        first,
        HarnessEvent::Ended(Ended {
            code: Some(1),
            signal: None,
            stopped: false,
        }),
    ));
    assert!(
        !rig.core.sessions().turning(),
        "background count is cleared when the harness process ends"
    );
    assert!(rig.exited, "retire completes once the crashed harness ends");
}

/// A daemon with a terminal open, its program running: the rig, the person and the terminal's id.
fn with_a_terminal() -> (Rig, ConnId, String) {
    let sh = Launch {
        argv: vec!["/bin/sh".to_owned()],
        env: BTreeMap::new(),
    };
    let shell = Shell {
        login: sh.clone(),
        marks: Marks::default(),
        command: sh,
        locale: None,
    };
    let mut rig = Rig::new();
    rig.core = (rig.core.with_shell(Some(shell))).with_restart(Restart::Replaces);
    let mut grant = DeviceGrant::owner();
    grant.decisions = (grant.decisions).with(Capability::TerminalsShell, Decision::Allow);
    let me = rig.client_with(grant);
    let open = json!({ "source": { "kind": "shell" }, "cwd": CWD, "cols": 80, "rows": 24 });
    let req = rig.request(me, "_ai.localix/terminals/open", open);
    let opened = Rig::answer_to(&rig.drain(me), req).unwrap();
    let id = opened["terminalId"].as_str().unwrap().to_owned();
    (rig, me, id)
}

/// The program of the terminal `id` ends by itself.
fn program_ends(rig: &mut Rig, id: &str) {
    let ended = Ended {
        code: Some(0),
        signal: None,
        stopped: false,
    };
    let id = TerminalId::new(id.to_owned());
    rig.feed(Input::Terminal(id, TerminalEvent::Exited(ended)));
}

/// Nobody asked for the update that replaced the program: a dev server or a build in a terminal
/// is not ended for it.
#[test]
fn a_retiring_daemon_waits_for_the_programs_in_terminals() {
    let (mut rig, _, terminal) = with_a_terminal();
    rig.feed(Input::Retire);
    assert!(!rig.exited, "the terminal's program runs");
    program_ends(&mut rig, &terminal);
    assert!(rig.exited, "nothing runs any more");
}

/// A restart is a person's word: it waits for turns alone, also of a daemon that retires.
#[test]
fn a_restart_asked_for_does_not_wait_for_terminals() {
    let (mut rig, me, _) = with_a_terminal();
    rig.feed(Input::Retire);
    assert!(!rig.exited);
    rig.request(me, "_ai.localix/daemon/restart", json!({}));
    assert!(rig.exited && rig.core.restarting());
}

#[test]
fn a_stop_ends_a_retiring_daemon_for_good() {
    let (mut rig, _, _) = with_a_terminal();
    rig.feed(Input::Retire);
    assert!(rig.core.retired());
    rig.feed(Input::Shutdown);
    assert!(rig.exited && !rig.core.retired(), "a stop wins");

    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    rig.feed(Input::Shutdown);
    assert!(!rig.exited, "its harness is ending");
    rig.feed(Input::Retire);
    assert!(!rig.core.retired(), "a stop asked first wins too");
}
