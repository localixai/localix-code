//! A connection that follows the terminals hears what each one it may reach says beyond its
//! screen, attached to none: its title, the program's status, its shell's steps with how long a
//! command ran, and its end, never a frame; one that unfollows hears no more, and a device that
//! may reach no terminal hears nothing although it follows (S1).

use localixd_contracts::time::Now;
use serde_json::{Value, json};

use super::rig::{Rig, STRANGER};

fn follow(rig: &mut Rig, conn: u64, on: bool) {
    let method = if on { "follow" } else { "unfollow" };
    let method = format!("_ai.localix/terminals/{method}");
    assert_eq!(rig.call(conn, &method, json!({})), Ok(json!({})));
}

#[test]
fn a_follower_hears_what_the_program_says_without_attaching() {
    let (mut rig, id) = Rig::shell(20, 5);
    let _ = rig.told(2);
    follow(&mut rig, 2, true);
    rig.output(
        &id,
        b"\x1b]2;build\x07\x1b]7501;state=blocked:needs=permission\x07",
    );
    let said = rig.told(2);
    let names: Vec<&str> = said.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["title", "status"], "never a frame: {said:?}");
    assert_eq!(said[0].1, json!({"title": "build"}));
}

#[test]
fn a_command_ended_says_how_long_it_ran() {
    let (mut rig, id) = Rig::shell(20, 5);
    follow(&mut rig, 2, true);
    rig.world.now = Now::from_millis(1_000);
    rig.output(&id, b"\x1b]133;A\x07$ \x1b]133;C\x07");
    rig.world.now = Now::from_millis(4_250);
    rig.output(&id, b"done\r\n\x1b]133;D;0\x07");
    let steps: Vec<Value> = rig
        .told(2)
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
    let (mut rig, id) = Rig::shell(20, 5);
    follow(&mut rig, 2, true);
    follow(&mut rig, 2, false);
    rig.output(&id, b"\x1b]2;quiet\x07");
    assert_eq!(rig.told(2), Vec::new());
    follow(&mut rig, 2, true);
    assert_eq!(rig.ends(&id, 0), []);
    let last = rig.seen.get(&(2, id)).and_then(|seen| seen.last.clone());
    assert_eq!(last.as_deref(), Some("_ai.localix/terminals/exited"));
}

#[test]
fn a_device_that_may_reach_no_terminal_hears_nothing_though_it_follows() {
    let (mut rig, id) = Rig::shell(20, 5);
    follow(&mut rig, STRANGER, true);
    rig.output(&id, b"\x1b]2;secret plans\x07\x1b]7501;state=working\x07");
    assert_eq!(rig.told(STRANGER), Vec::new());
}

/// "A sign-in the person cancelled is not an event": a terminal a client closed ends by that
/// close (SIGHUP, so the program's code is the signal's echo, 129); a follower hears it closed,
/// with no code to read as a failure. A program that ends of itself still says how.
#[test]
fn a_closed_terminal_is_told_closed_and_not_by_its_programs_echo() {
    let (mut rig, id) = Rig::shell(20, 5);
    follow(&mut rig, 2, true);
    let close = json!({ "terminalId": id });
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/close", close),
        Ok(json!({}))
    );
    assert_eq!(rig.ends(&id, 129), []);
    let ends: Vec<Value> = (rig.exits.iter())
        .filter(|(conn, _)| *conn == 2)
        .map(|(_, end)| end.clone())
        .collect();
    assert_eq!(ends, [json!({ "closed": true })]);
    let (mut rig, id) = Rig::shell(20, 5);
    follow(&mut rig, 2, true);
    assert_eq!(rig.ends(&id, 129), []);
    let ends: Vec<Value> = (rig.exits.iter())
        .filter(|(conn, _)| *conn == 2)
        .map(|(_, end)| end.clone())
        .collect();
    assert_eq!(ends, [json!({ "code": 129 })]);
}
