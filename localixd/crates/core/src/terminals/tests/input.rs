//! What a client does to a terminal beyond typing text: the pointer and the wheel in cells, focus,
//! Alt as Meta, each encoded as the program asked; and a frame sent at once after a client acts,
//! the due moment still bounding a burst of output.

use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::Rig;
use crate::io::{Bytes, TerminalEvent};

/// A rig with one shell terminal opened by connection 1, of 20 columns and 5 rows.
fn opened() -> (Rig, TerminalId) {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    rig.frames.clear();
    (rig, id)
}

fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    assert_eq!(rig.settle(), Vec::new());
}

fn input(rig: &mut Rig, id: &TerminalId, events: &Value) -> Vec<u8> {
    rig.sent.clear();
    let params = json!({"terminalId": id, "events": events});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/input", params),
        Ok(json!({}))
    );
    std::mem::take(&mut rig.sent)
}

#[test]
fn the_pointer_goes_to_a_program_that_takes_the_mouse_and_to_no_other() {
    let (mut rig, id) = opened();
    let press = json!([{"type": "mouse", "action": "press", "button": "left", "x": 3, "y": 1}]);
    assert_eq!(input(&mut rig, &id, &press), b"", "a shell takes no mouse");
    output(&mut rig, &id, b"\x1b[?1000h\x1b[?1006h");
    rig.flush();
    assert!(
        rig.frames.last().unwrap().mouse_taken.is_some(),
        "the frame says it is taken"
    );
    assert_eq!(input(&mut rig, &id, &press), b"\x1b[<0;4;2M");
    let release = json!([{"type": "mouse", "action": "release", "button": "left", "x": 3, "y": 1}]);
    assert_eq!(input(&mut rig, &id, &release), b"\x1b[<0;4;2m");
    let alt = json!([{"type": "mouse", "action": "press", "button": "left", "x": 0, "y": 0,
        "mods": {"alt": true}}]);
    assert_eq!(
        input(&mut rig, &id, &alt),
        b"",
        "Alt keeps the pointer the person's"
    );
    let wheel = json!([{"type": "wheel", "by": -2, "x": 0, "y": 0}]);
    assert_eq!(input(&mut rig, &id, &wheel), b"\x1b[<64;1;1M\x1b[<64;1;1M");
}

#[test]
fn focus_and_alt_as_meta_are_told_as_the_program_asked() {
    let (mut rig, id) = opened();
    let focus = json!([{"type": "focus", "on": true}]);
    assert_eq!(input(&mut rig, &id, &focus), b"", "not asked for");
    output(&mut rig, &id, b"\x1b[?1004h");
    assert_eq!(input(&mut rig, &id, &focus), b"\x1b[I");
    let off = json!([{"type": "focus", "on": false}]);
    assert_eq!(input(&mut rig, &id, &off), b"\x1b[O");
    let meta = json!([{"type": "key", "code": "KeyB", "text": "b", "mods": {"alt": true},
        "optionMeta": true}]);
    assert_eq!(input(&mut rig, &id, &meta), b"\x1bb");
}

#[test]
fn the_wheel_and_scroll_move_the_view_toward_history_for_negative() {
    let (mut rig, id) = opened();
    let lines: Vec<u8> = (0..30)
        .flat_map(|n| format!("line {n}\r\n").into_bytes())
        .collect();
    output(&mut rig, &id, &lines);
    rig.flush();
    let at_bottom = rig.frames.last().unwrap().scroll;
    let wheel = json!([{"type": "wheel", "by": -3, "x": 0, "y": 0}]);
    assert_eq!(
        input(&mut rig, &id, &wheel),
        b"",
        "a shell's wheel moves the view"
    );
    let moved = rig.frames.last().unwrap().scroll;
    assert_eq!(
        moved.offset.get() + 3,
        at_bottom.offset.get(),
        "sent at once, 3 rows up"
    );
    let scroll = json!({"terminalId": id, "by": 2});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/scroll", scroll),
        Ok(json!({}))
    );
    let back = rig.frames.last().unwrap().scroll;
    assert_eq!(
        back.offset.get(),
        moved.offset.get() + 2,
        "2 rows down, at once"
    );
}

#[test]
fn the_echo_of_typing_is_sent_at_once_and_a_burst_after_it_waits() {
    let (mut rig, id) = opened();
    input(&mut rig, &id, &json!([{"type": "text", "text": "a"}]));
    let before = rig.frames.len();
    output(&mut rig, &id, b"a");
    assert_eq!(
        rig.frames.len(),
        before + 1,
        "the echo is drawn before any due moment"
    );
    output(&mut rig, &id, b"bcd");
    assert_eq!(
        rig.frames.len(),
        before + 1,
        "what follows waits for the due moment"
    );
    rig.flush();
    assert_eq!(rig.frames.len(), before + 2);
}

#[test]
fn typing_at_bottom_and_clamped_scrolls_send_no_wasted_frames() {
    let (mut rig, id) = opened();
    let lines: Vec<u8> = (0..12)
        .flat_map(|n| format!("line {n}\r\n").into_bytes())
        .collect();
    output(&mut rig, &id, &lines);
    rig.flush();
    rig.frames.clear();
    // Already at the bottom: scrolling further down or typing before echo sends nothing.
    let down = json!({"terminalId": id, "by": 5});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/scroll", down),
        Ok(json!({}))
    );
    input(&mut rig, &id, &json!([{"type": "text", "text": "x"}]));
    assert_eq!(rig.frames.len(), 0, "no redraw when the view did not move");
    // Scroll to the very top, then scrolling further up sends nothing more.
    let to_top = json!({"terminalId": id, "by": -100});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/scroll", to_top),
        Ok(json!({}))
    );
    assert_eq!(rig.frames.len(), 1);
    let past_top = json!({"terminalId": id, "by": -5});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/scroll", past_top),
        Ok(json!({}))
    );
    assert_eq!(rig.frames.len(), 1, "clamped at top sends no second frame");
    // Typing while scrolled back snaps straight to the bottom at once.
    input(&mut rig, &id, &json!([{"type": "text", "text": "y"}]));
    assert_eq!(rig.frames.len(), 2, "snap back from history draws at once");
}
