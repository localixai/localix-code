//! A replay of a session the harness holds open: v1's `session/load` is refused for a session
//! already loaded, so the translator closes it there first and loads it after, under the core's
//! one request; a session not open, or a harness that cannot close, is loaded at once.

use super::rig::{self, ask};
use localixd_contracts::frame::{Inbound, ToHarness};
use serde_json::{Value, json};

fn harness(close: bool) -> crate::HarnessV1 {
    let mut caps = json!({ "loadSession": true });
    if close {
        caps["sessionCapabilities"] = json!({ "close": {} });
    }
    rig::harness(caps)
}

fn sent(
    harness: &mut crate::HarnessV1,
    n: u64,
    method: &'static str,
    params: Value,
) -> Vec<ToHarness> {
    let step = harness.to_harness(ToHarness::Request {
        ask: ask(n),
        method,
        params,
    });
    rig::checked_to_harness(&step, Some(method));
    step.on
}

fn answer(
    harness: &mut crate::HarnessV1,
    n: u64,
    result: Value,
) -> crate::Step<Inbound, ToHarness> {
    harness.from_harness(Inbound::Answer {
        ask: ask(n),
        result: Ok(result),
    })
}

fn methods(frames: &[ToHarness]) -> Vec<&str> {
    frames
        .iter()
        .filter_map(|frame| match frame {
            ToHarness::Request { method, .. } => Some(*method),
            ToHarness::Initialize { .. }
            | ToHarness::Notify { .. }
            | ToHarness::Answer { .. }
            | ToHarness::Withdraw(_) => None,
        })
        .collect()
}

fn replay() -> Value {
    json!({ "sessionId": "s1", "cwd": "/w", "replayFrom": { "type": "start" }, "mcpServers": [] })
}

/// `s1` made in the harness by `session/new`, so it holds it open.
fn opened(harness: &mut crate::HarnessV1) {
    sent(
        harness,
        1,
        "session/new",
        json!({ "cwd": "/w", "mcpServers": [] }),
    );
    answer(harness, 1, json!({ "sessionId": "s1" }));
}

#[test]
fn a_replay_of_a_session_open_there_closes_it_then_loads_it() {
    let mut harness = harness(true);
    opened(&mut harness);
    let on = sent(&mut harness, 2, "session/resume", replay());
    assert_eq!(methods(&on), ["session/close"]);
    let ToHarness::Request {
        ask: closing,
        params,
        ..
    } = &on[0]
    else {
        panic!("{on:?}")
    };
    assert_eq!(
        (*closing, params["sessionId"].clone()),
        (ask(2), json!("s1"))
    );
    // Closed: the load goes on under the same request, and the core is told nothing yet.
    let step = answer(&mut harness, 2, json!({}));
    assert!(step.on.is_empty(), "{step:?}");
    assert_eq!(methods(&step.back), ["session/load"]);
    let ToHarness::Request {
        ask: loading,
        params,
        ..
    } = &step.back[0]
    else {
        panic!("{step:?}")
    };
    assert_eq!(
        (*loading, params["sessionId"].clone()),
        (ask(2), json!("s1"))
    );
    // Loaded: the core hears the replay's end and its answer, as for any load.
    let step = answer(&mut harness, 2, json!({}));
    rig::checked_from_harness(&step, Some("session/resume"));
    assert_eq!(
        rig::updates_to_core(&step.on),
        [
            json!({ "sessionUpdate": "replay_complete" }),
            json!({ "sessionUpdate": "state_update", "state": "idle" })
        ]
    );
    // Open again after the load: the next replay closes it again.
    assert_eq!(
        methods(&sent(&mut harness, 3, "session/resume", replay())),
        ["session/close"]
    );
}

#[test]
fn a_replay_of_a_session_not_open_there_loads_it_at_once() {
    let mut harness = harness(true);
    assert_eq!(
        methods(&sent(&mut harness, 1, "session/resume", replay())),
        ["session/load"]
    );
}

/// A turn ends only by `session/cancel` (D6): a close would end it, and v1 says nothing of a load
/// beside one.
#[test]
fn a_replay_asked_for_while_a_turn_runs_is_refused_and_the_turn_goes_on() {
    for close in [true, false] {
        let mut harness = harness(close);
        opened(&mut harness);
        let prompt = json!({ "sessionId": "s1", "prompt": [{ "type": "text", "text": "hi" }] });
        sent(&mut harness, 2, "session/prompt", prompt);
        let step = harness.to_harness(ToHarness::Request {
            ask: ask(3),
            method: "session/resume",
            params: replay(),
        });
        assert!(step.on.is_empty(), "the harness hears nothing: {step:?}");
        let [
            Inbound::Answer {
                ask: refused,
                result: Err(error),
            },
        ] = &step.back[..]
        else {
            panic!("{step:?}")
        };
        assert_eq!((*refused, i32::from(error.code)), (ask(3), -32602));
        // The turn's own end is the harness's to say, and its history can be asked for then.
        let step = answer(&mut harness, 2, json!({ "stopReason": "end_turn" }));
        let idle =
            json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" });
        assert_eq!(rig::updates_to_core(&step.on), [idle]);
        let on = sent(&mut harness, 4, "session/resume", replay());
        let asked = if close {
            "session/close"
        } else {
            "session/load"
        };
        assert_eq!(methods(&on), [asked]);
    }
}

#[test]
fn a_session_the_core_closed_is_loaded_at_once() {
    let mut harness = harness(true);
    opened(&mut harness);
    sent(
        &mut harness,
        2,
        "session/close",
        json!({ "sessionId": "s1" }),
    );
    answer(&mut harness, 2, json!({}));
    assert_eq!(
        methods(&sent(&mut harness, 3, "session/resume", replay())),
        ["session/load"]
    );
}

#[test]
fn a_harness_that_cannot_close_is_asked_to_load_as_before() {
    let mut harness = harness(false);
    opened(&mut harness);
    assert_eq!(
        methods(&sent(&mut harness, 2, "session/resume", replay())),
        ["session/load"]
    );
}

#[test]
fn a_reopen_load_error_reaches_the_core_and_clears_open_state() {
    let mut harness = harness(true);
    opened(&mut harness);
    assert_eq!(
        methods(&sent(&mut harness, 2, "session/resume", replay())),
        ["session/close"]
    );
    let step = answer(&mut harness, 2, json!({}));
    assert_eq!(methods(&step.back), ["session/load"]);
    let error = localixd_contracts::acp::Error::new(-32002, "Session not found");
    let step = harness.from_harness(Inbound::Answer {
        ask: ask(2),
        result: Err(error),
    });
    assert!(step.back.is_empty(), "{step:?}");
    assert_eq!(step.on.len(), 1, "{step:?}");
    let Inbound::Answer {
        ask: answered,
        result: Err(got),
    } = &step.on[0]
    else {
        panic!("{step:?}");
    };
    assert_eq!((*answered, i32::from(got.code)), (ask(2), -32002));
    assert_eq!(got.message, "Session not found");
    // The failed load left the session closed, so the next replay asks to load directly.
    assert_eq!(
        methods(&sent(&mut harness, 3, "session/resume", replay())),
        ["session/load"]
    );
}

#[test]
fn a_withdrawn_reopen_does_not_load_after_close() {
    let mut harness = harness(true);
    opened(&mut harness);
    assert_eq!(
        methods(&sent(&mut harness, 2, "session/resume", replay())),
        ["session/close"]
    );
    let withdrew = harness.to_harness(ToHarness::Withdraw(ask(2)));
    assert_eq!(withdrew.on, vec![ToHarness::Withdraw(ask(2))]);
    let step = answer(&mut harness, 2, json!({}));
    assert!(step.back.is_empty(), "no load after withdrawal: {step:?}");
}

#[test]
fn a_withdrawn_load_still_tracks_open_if_harness_answers_ok() {
    let mut harness = harness(true);
    assert_eq!(
        methods(&sent(&mut harness, 1, "session/resume", replay())),
        ["session/load"]
    );
    let withdrew = harness.to_harness(ToHarness::Withdraw(ask(1)));
    assert_eq!(withdrew.on, vec![ToHarness::Withdraw(ask(1))]);
    // Late Ok answer still marks `s1` open so a later replay closes it first.
    let _ = answer(&mut harness, 1, json!({}));
    assert_eq!(
        methods(&sent(&mut harness, 2, "session/resume", replay())),
        ["session/close"]
    );
}

fn quiet_resume() -> Value {
    json!({ "sessionId": "s1", "cwd": "/w", "mcpServers": [] })
}

fn says(harness: &mut crate::HarnessV1, update: Value) -> Vec<Value> {
    let step = harness.from_harness(rig::note("session/update", rig::update("s1", update)));
    rig::checked_from_harness(&step, None);
    rig::updates_to_core(&step.on)
}

/// v2 requires of every agent a resume that replays nothing; of v1's, one with `loadSession` alone
/// opens a session only by replaying it. The core that asked for no history is told none.
#[test]
fn a_resume_without_history_is_a_load_whose_replay_is_dropped_where_that_is_all_there_is() {
    let mut harness = harness(false);
    let on = sent(&mut harness, 2, "session/resume", quiet_resume());
    assert_eq!(methods(&on), ["session/load"]);
    let text = |text: &str| json!({ "type": "text", "text": text });
    for replayed in [
        json!({ "sessionUpdate": "user_message_chunk", "content": text("hello") }),
        json!({ "sessionUpdate": "agent_thought_chunk", "content": text("hm") }),
        json!({ "sessionUpdate": "agent_message_chunk", "content": text("hi") }),
        json!({ "sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Run ls" }),
        json!({ "sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed" }),
        json!({ "sessionUpdate": "plan", "entries": [] }),
    ] {
        assert_eq!(says(&mut harness, replayed), Vec::<Value>::new());
    }
    // What the session is now is not its history.
    let commands = json!({ "sessionUpdate": "available_commands_update", "availableCommands": [] });
    assert_eq!(says(&mut harness, commands).len(), 1);
    // Opened: no replay's end is said, as none was asked for, and what comes after is live.
    let step = answer(&mut harness, 2, json!({}));
    rig::checked_from_harness(&step, Some("session/resume"));
    assert_eq!(
        rig::updates_to_core(&step.on),
        [json!({ "sessionUpdate": "state_update", "state": "idle" })]
    );
    let live = json!({ "sessionUpdate": "agent_message_chunk", "content": text("now") });
    assert_eq!(says(&mut harness, live).len(), 1);
}

#[test]
fn a_load_that_fails_drops_nothing_of_the_next_one() {
    let mut harness = harness(false);
    sent(&mut harness, 2, "session/resume", quiet_resume());
    harness.from_harness(Inbound::Answer {
        ask: ask(2),
        result: Err(localixd_contracts::acp::Error::internal_error()),
    });
    sent(&mut harness, 3, "session/resume", replay());
    let replayed = json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "hi" } });
    assert_eq!(says(&mut harness, replayed).len(), 1);
}

#[test]
fn a_harness_that_opens_no_session_is_asked_nothing() {
    let mut harness = rig::harness(json!({}));
    let step = harness.to_harness(ToHarness::Request {
        ask: ask(2),
        method: "session/resume",
        params: quiet_resume(),
    });
    assert!(step.on.is_empty(), "{step:?}");
    assert_eq!(step.back.len(), 1);
}
