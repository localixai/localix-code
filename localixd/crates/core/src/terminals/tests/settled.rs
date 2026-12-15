//! The settled wait as an agent uses it: answered as it ends, met by its text or by nothing
//! named; counting from what a client typed, whether or not a wait was asked of the terminal
//! before; and the typing it counts from left for the next wait by one refused.

use serde_json::{Value, json};

use super::agents::{open, output};
use super::rig::Rig;
use crate::io::TerminalEvent;

#[test]
fn a_settled_wait_is_answered_as_it_ends() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let wait = |rig: &mut Rig, until: Value| {
        let params = json!({"terminalId": id, "for": until, "timeoutMs": 10_000});
        rig.send(1, "_ai.localix/terminals/wait", params)
    };
    // Nothing comes: quiet after a second and a half.
    let start = rig.world.now;
    assert_eq!(wait(&mut rig, json!({"kind": "settled"})), []);
    let answers = rig.flush_answers();
    assert_eq!(answers, [Ok(json!({"met": true, "until": "settled"}))]);
    assert_eq!(rig.world.now.as_millis() - start.as_millis(), 1500);
    // Typed, echoed, then asked again for what was typed: the echo counts as before.
    let input = json!({"terminalId": id, "events": [{"type": "text", "text": "echo ok\r"}]});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/input", input),
        Ok(json!({}))
    );
    assert_eq!(output(&mut rig, &id, b"echo ok\r\n"), []);
    let after = json!({"kind": "settled", "text": "ok", "afterInput": true});
    assert_eq!(wait(&mut rig, after), []);
    let answered = output(&mut rig, &id, b"ok\r\n");
    assert_eq!(answered, [Ok(json!({"met": true, "until": "matched"}))]);
    // A command the shell marks: finished with its status and how long it took.
    assert_eq!(wait(&mut rig, json!({"kind": "settled"})), []);
    assert_eq!(output(&mut rig, &id, b"\x1b]133;C\x07"), []);
    rig.world.now = rig.world.now.after(std::time::Duration::from_millis(250));
    assert_eq!(output(&mut rig, &id, b"\x1b]133;D;3\x07"), []);
    let done = rig.flush_answers();
    assert_eq!(
        done,
        [Ok(
            json!({"met": true, "exit": 3, "until": "finished", "tookMs": 250})
        )]
    );
    // The program ends before the text named shows: not met; with none named, met.
    assert_eq!(
        wait(&mut rig, json!({"kind": "settled", "text": "never"})),
        []
    );
    assert_eq!(wait(&mut rig, json!({"kind": "settled"})), []);
    let ended = crate::input::Ended {
        code: Some(2),
        signal: None,
        stopped: false,
    };
    (rig.terminals).heard(&mut rig.world, &id, TerminalEvent::Exited(ended));
    let exited = |met| Ok(json!({"met": met, "exit": 2, "until": "exited"}));
    assert_eq!(rig.settle(), [exited(false), exited(true)]);
    let after = wait(&mut rig, json!({"kind": "settled", "text": "never"}));
    assert_eq!(after, [exited(false)], "and once it has ended");
}

/// What was typed before any wait was asked of the terminal still counts: its echo is not the
/// answer, the line after it is.
#[test]
fn the_first_wait_after_typing_counts_from_the_input() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let input = json!({"terminalId": id, "events": [{"type": "text", "text": "echo ok\r"}]});
    assert!(rig.call(1, "_ai.localix/terminals/input", input).is_ok());
    let after = json!({"kind": "settled", "text": "ok", "afterInput": true});
    let params = json!({"terminalId": id, "for": after, "timeoutMs": 10_000});
    assert_eq!(rig.send(1, "_ai.localix/terminals/wait", params), []);
    assert_eq!(output(&mut rig, &id, b"echo ok\r\n"), [], "its own echo");
    let answered = output(&mut rig, &id, b"ok\r\n");
    assert_eq!(answered, [Ok(json!({"met": true, "until": "matched"}))]);
}

/// A wait refused leaves the typing for the next: the command that input started, ended
/// before the next wait was asked, is still what that wait was asked about.
#[test]
fn a_wait_refused_leaves_the_typing_for_the_next() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let wait = |rig: &mut Rig, until: Value| {
        let params = json!({"terminalId": id, "for": until, "timeoutMs": 10_000});
        rig.send(1, "_ai.localix/terminals/wait", params)
    };
    let input = json!({"terminalId": id, "events": [{"type": "text", "text": "true\r"}]});
    assert!(rig.call(1, "_ai.localix/terminals/input", input).is_ok());
    assert_eq!(output(&mut rig, &id, b"\x1b]133;C\x07\x1b]133;D;0\x07"), []);
    for _ in 0..64 {
        assert_eq!(wait(&mut rig, json!({"kind": "text", "text": "zz"})), []);
    }
    assert_eq!(wait(&mut rig, json!({"kind": "settled"})), [Err(-32602)]);
    let met = output(&mut rig, &id, b"zz");
    assert_eq!(met.len(), 64, "the text waits met");
    rig.world.now = rig.world.now.after(std::time::Duration::from_millis(50));
    let finished = wait(&mut rig, json!({"kind": "settled"}));
    assert_eq!(
        finished,
        [Ok(
            json!({"met": true, "exit": 0, "until": "finished", "tookMs": 0})
        )]
    );
}
