//! How many terminals run at once (S6): a terminal whose program ended holds no place, so the
//! person is never refused for shells that are gone; the oldest ended one is let go of, told as
//! gone, when a new one needs its place, so what the daemon keeps stays bounded. With as many
//! running as may run, an open is refused with its own code, how many may run and why.

use localixd_contracts::frame::{ReqId, ToClient};
use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::super::{Call, TerminalLimits};
use super::rig::Rig;
use crate::ConnId;
use crate::effect::Effect;
use crate::input::Ended;
use crate::io::TerminalEvent;
use crate::machine::{Caller, Machine as _};
use crate::route::{Family as _, Parsed};

/// The daemon's code for an open past the terminals that may run at once.
const TERMINALS_FULL: i32 = -32015;

/// A rig on which two terminals may run at once.
fn rig() -> Rig {
    let mut rig = Rig::new();
    rig.terminals.limit(TerminalLimits {
        open: 2,
        ..TerminalLimits::default()
    });
    rig
}

fn shell() -> Value {
    json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 4})
}

/// Opens a shell from connection 1: its id.
fn open(rig: &mut Rig) -> TerminalId {
    let said = rig.call(1, "_ai.localix/terminals/open", shell()).unwrap();
    serde_json::from_value(said["terminalId"].clone()).unwrap()
}

/// Its program ends by itself (`exit` typed, it crashed).
fn exits(rig: &mut Rig, id: &TerminalId) {
    let ended = Ended {
        code: Some(0),
        signal: None,
        stopped: false,
    };
    (rig.terminals).heard(&mut rig.world, id, TerminalEvent::Exited(ended));
    rig.settle();
}

/// The ids `list` gives connection 1, oldest first.
fn listed(rig: &mut Rig) -> Vec<TerminalId> {
    let said = rig
        .call(1, "_ai.localix/terminals/list", Value::Null)
        .unwrap();
    let terminals = said["terminals"].as_array().unwrap().iter();
    let ids = terminals.map(|entry| serde_json::from_value(entry["terminalId"].clone()));
    ids.collect::<Result<_, _>>().unwrap()
}

/// An open from connection 1 that is refused at once: the error as it is answered.
fn refused(rig: &mut Rig) -> (i32, String, Value) {
    let Parsed::Mine(Ok(call)) = Call::parse("_ai.localix/terminals/open", shell()) else {
        panic!("open does not parse");
    };
    let from = Caller {
        conn: ConnId::new(1),
        req: ReqId::new(99),
    };
    rig.terminals.call(&mut rig.world, from, call);
    let out = std::mem::take(&mut rig.world.out);
    let answer = out.into_iter().find_map(|effect| {
        if let Effect::Client(_, ToClient::Answer { result, .. }) = effect {
            Some(result)
        } else {
            None
        }
    });
    let error = answer.expect("answered at once").unwrap_err();
    let data = error.data.unwrap_or_default();
    (i32::from(error.code), error.message, data)
}

#[test]
fn past_the_terminals_that_may_run_an_open_is_refused_with_its_own_code_and_why() {
    let mut rig = rig();
    open(&mut rig);
    open(&mut rig);
    let (code, message, data) = refused(&mut rig);
    assert_eq!(code, TERMINALS_FULL, "never an internal error");
    assert_eq!(message, "as many terminals run as may run at once");
    assert_eq!(data["most"], 2, "{data}");
    let reason = data["reason"].as_str().unwrap_or_default();
    assert!(
        reason.contains("at most 2") && reason.contains("close one"),
        "{reason}"
    );
}

#[test]
fn a_terminal_whose_program_ended_holds_no_place() {
    let mut rig = rig();
    let first = open(&mut rig);
    let second = open(&mut rig);
    exits(&mut rig, &first);
    assert_eq!(
        listed(&mut rig),
        [first.clone(), second.clone()],
        "kept to be read"
    );
    let third = open(&mut rig);
    assert_eq!(
        listed(&mut rig),
        [second, third],
        "the oldest ended one is let go of for the new one"
    );
    assert!(rig.terminals.count() <= 2, "what is kept stays bounded");
    let told = rig.exits.last().cloned().unwrap();
    assert_eq!(
        told,
        (1, json!({"closed": true})),
        "its viewer is told it is gone"
    );
}

#[test]
fn every_program_ended_leaves_every_place_free() {
    let mut rig = rig();
    for _ in 0..3 {
        let one = open(&mut rig);
        let two = open(&mut rig);
        exits(&mut rig, &one);
        exits(&mut rig, &two);
    }
    open(&mut rig);
    open(&mut rig);
    assert_eq!(
        refused(&mut rig).0,
        TERMINALS_FULL,
        "two run: the third waits for a close"
    );
}

#[test]
fn a_terminal_being_closed_holds_its_place_until_its_program_ends() {
    let mut rig = rig();
    let first = open(&mut rig);
    open(&mut rig);
    let closed = rig.call(
        1,
        "_ai.localix/terminals/close",
        json!({"terminalId": first}),
    );
    assert_eq!(closed, Ok(json!({})));
    assert_eq!(
        refused(&mut rig).0,
        TERMINALS_FULL,
        "its program still runs"
    );
    let ended = Ended {
        code: None,
        signal: Some(1),
        stopped: false,
    };
    (rig.terminals).heard(&mut rig.world, &first, TerminalEvent::Exited(ended));
    rig.settle();
    open(&mut rig);
}
