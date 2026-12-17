//! A connection that follows the terminals hears what each one it may reach says beyond its
//! screen, attached to none: its title, the program's status, its shell's steps with how long a
//! command ran, and its end, never a frame; one that unfollows hears no more, and a device that
//! may reach no terminal hears nothing although it follows (S1).

use localixd_contracts::ids::TerminalId;
use localixd_contracts::time::Now;
use serde_json::{Value, json};

use super::rig::{Rig, STRANGER};
use crate::input::Ended;
use crate::io::{Bytes, TerminalEvent};

/// A rig with one shell terminal opened by connection 1, which views it; connection 2 views none.
fn opened() -> (Rig, TerminalId) {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    (rig, id)
}

fn follow(rig: &mut Rig, conn: u64, on: bool) {
    let method = if on { "follow" } else { "unfollow" };
    let method = format!("_ai.localix/terminals/{method}");
    assert_eq!(rig.call(conn, &method, json!({})), Ok(json!({})));
}

fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    assert_eq!(rig.settle(), Vec::new());
}

/// The last word of each method `conn` heard since the last time, with its params.
fn heard(rig: &mut Rig, conn: u64) -> Vec<(String, Value)> {
    let (theirs, rest) = std::mem::take(&mut rig.events)
        .into_iter()
        .partition(|(to, ..)| *to == conn);
    rig.events = rest;
    (theirs.into_iter())
        .map(|(_, method, mut params)| {
            params.as_object_mut().unwrap().remove("terminalId");
            (method.rsplit('/').next().unwrap().to_owned(), params)
        })
        .collect()
}

#[test]
fn a_follower_hears_what_the_program_says_without_attaching() {
    let (mut rig, id) = opened();
    let _ = heard(&mut rig, 2);
    follow(&mut rig, 2, true);
    output(
        &mut rig,
        &id,
        b"\x1b]2;build\x07\x1b]7501;state=blocked:needs=permission\x07",
    );
    let said = heard(&mut rig, 2);
    let names: Vec<&str> = said.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["title", "status"], "never a frame: {said:?}");
    assert_eq!(said[0].1, json!({"title": "build"}));
}

#[test]
fn a_command_ended_says_how_long_it_ran() {
    let (mut rig, id) = opened();
    follow(&mut rig, 2, true);
    rig.world.now = Now::from_millis(1_000);
    output(&mut rig, &id, b"\x1b]133;A\x07$ \x1b]133;C\x07");
    rig.world.now = Now::from_millis(4_250);
    output(&mut rig, &id, b"done\r\n\x1b]133;D;0\x07");
    let steps: Vec<Value> = heard(&mut rig, 2)
        .into_iter()
        .filter(|(name, _)| name == "step")
        .map(|(_, params)| params)
        .collect();
    assert_eq!(
        steps.last(),
        Some(&json!({"step": "commandEnded", "exit": 0, "ranMs": 3_250}))
    );
}

#[test]
fn a_follower_hears_the_end_and_one_that_unfollows_hears_no_more() {
    let (mut rig, id) = opened();
    follow(&mut rig, 2, true);
    follow(&mut rig, 2, false);
    output(&mut rig, &id, b"\x1b]2;quiet\x07");
    assert_eq!(heard(&mut rig, 2), Vec::new());
    follow(&mut rig, 2, true);
    let ended = TerminalEvent::Exited(Ended {
        code: Some(0),
        signal: None,
        stopped: false,
    });
    rig.terminals.heard(&mut rig.world, &id, ended);
    assert_eq!(rig.settle(), Vec::new());
    let last = rig.seen.get(&(2, id)).and_then(|seen| seen.last.clone());
    assert_eq!(last.as_deref(), Some("_ai.localix/terminals/exited"));
}

#[test]
fn a_device_that_may_reach_no_terminal_hears_nothing_though_it_follows() {
    let (mut rig, id) = opened();
    follow(&mut rig, STRANGER, true);
    output(
        &mut rig,
        &id,
        b"\x1b]2;secret plans\x07\x1b]7501;state=working\x07",
    );
    assert_eq!(heard(&mut rig, STRANGER), Vec::new());
}

/// "A sign-in the person cancelled is not an event": a terminal a client closed ends by that
/// close (SIGHUP, so the program's code is the signal's echo, 129); a follower hears it closed,
/// with no code to read as a failure. A program that ends of itself still says how.
#[test]
fn a_closed_terminal_is_told_closed_and_not_by_its_programs_echo() {
    let (mut rig, id) = opened();
    follow(&mut rig, 2, true);
    let close = json!({ "terminalId": id });
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/close", close),
        Ok(json!({}))
    );
    let echo = TerminalEvent::Exited(Ended {
        code: Some(129),
        signal: None,
        stopped: false,
    });
    rig.terminals.heard(&mut rig.world, &id, echo);
    assert_eq!(rig.settle(), Vec::new());
    let ends: Vec<Value> = (rig.exits.iter())
        .filter(|(conn, _)| *conn == 2)
        .map(|(_, end)| end.clone())
        .collect();
    assert_eq!(ends, [json!({ "closed": true })]);
    let (mut rig, id) = opened();
    follow(&mut rig, 2, true);
    let failed = TerminalEvent::Exited(Ended {
        code: Some(129),
        signal: None,
        stopped: false,
    });
    rig.terminals.heard(&mut rig.world, &id, failed);
    assert_eq!(rig.settle(), Vec::new());
    let ends: Vec<Value> = (rig.exits.iter())
        .filter(|(conn, _)| *conn == 2)
        .map(|(_, end)| end.clone())
        .collect();
    assert_eq!(ends, [json!({ "code": 129 })]);
}
