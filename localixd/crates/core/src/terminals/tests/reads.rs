//! What a client reads of a terminal without viewing it: its text (the screen, or the last rows
//! of its history, cut to a bound), its whole screen as one frame that moves no viewer's view,
//! and a wait for a text, a prompt, a command's end or the program's end, answered when it comes,
//! when its time runs out, or unmet when the program ends first; bounded per terminal (S6), and
//! refused to a device that may not reach the terminal (S1).

use localixd_contracts::ext::terminal_frame::TerminalFrame;
use localixd_contracts::ext::terminal_read::TEXT_MOST;
use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::{Rig, STRANGER, Seen};
use crate::ConnId;
use crate::input::Ended;
use crate::io::{Bytes, TerminalEvent};
use crate::machine::Machine;

/// A rig with one shell terminal of `cols` by 5 opened by connection 1.
fn opened(cols: u64) -> (Rig, TerminalId) {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": cols, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    (rig, id)
}

/// The program writes `bytes`: what it answered by it.
fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) -> Vec<Result<Value, i32>> {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    rig.settle()
}

fn text(rig: &mut Rig, id: &TerminalId, rest: &Value) -> Value {
    let mut params = json!({"terminalId": id});
    params
        .as_object_mut()
        .unwrap()
        .extend(rest.as_object().unwrap().clone());
    rig.call(1, "_ai.localix/terminals/text", params).unwrap()
}

fn wait(rig: &mut Rig, id: &TerminalId, until: &Value, ms: u64) -> Vec<Result<Value, i32>> {
    let params = json!({"terminalId": id, "for": until, "timeoutMs": ms});
    rig.send(1, "_ai.localix/terminals/wait", params)
}

#[test]
fn text_reads_the_screen_or_the_last_rows_and_moves_no_view() {
    let (mut rig, id) = opened(20);
    let lines = (1..=12)
        .map(|n| format!("l{n}\r\n"))
        .collect::<Vec<_>>()
        .concat();
    assert_eq!(output(&mut rig, &id, format!("{lines}$ ").as_bytes()), []);
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", json!({"terminalId": id})),
        Ok(json!({}))
    );
    let scroll = json!({"terminalId": id, "by": -3});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/scroll", scroll),
        Ok(json!({}))
    );
    rig.flush();
    let offset = rig.seen[&(2, id.clone())].offset;
    assert_eq!(
        text(&mut rig, &id, &json!({})),
        json!({"text": "l9\nl10\nl11\nl12\n$"})
    );
    let last = json!({"from": "history", "lines": 3});
    assert_eq!(text(&mut rig, &id, &last), json!({"text": "l11\nl12\n$"}));
    let all: Vec<String> = (1..=12).map(|n| format!("l{n}")).collect();
    let history = text(&mut rig, &id, &json!({"from": "history"}));
    assert_eq!(history, json!({"text": format!("{}\n$", all.join("\n"))}));
    assert_eq!(output(&mut rig, &id, b"x"), []);
    rig.flush();
    assert_eq!(
        rig.seen[&(2, id.clone())].offset,
        offset,
        "a viewer's place is its own"
    );
    let refused = rig.call(
        STRANGER,
        "_ai.localix/terminals/text",
        json!({"terminalId": id}),
    );
    assert_eq!(refused, Err(-32003));
}

#[test]
fn text_past_its_bound_keeps_the_newest_whole_lines() {
    let (mut rig, id) = opened(1000);
    let lines = (0..1100).map(|n| format!("{n:04}{}\r\n", "a".repeat(995)));
    let lines = lines.collect::<Vec<_>>().concat();
    assert_eq!(output(&mut rig, &id, lines.as_bytes()), []);
    let read = text(&mut rig, &id, &json!({"from": "history", "lines": 2000}));
    assert_eq!(read["cut"], json!(true));
    let text = read["text"].as_str().unwrap();
    assert!(text.len() <= TEXT_MOST, "{} bytes", text.len());
    assert!(text.ends_with(&format!("1099{}", "a".repeat(995))));
    let first = text.lines().next().unwrap();
    assert_eq!(first.len(), 999, "a whole line first: {:?}", first.get(..8));
}

#[test]
fn a_snapshot_is_the_whole_screen_and_leaves_each_view_as_it_was() {
    let (mut rig, id) = opened(20);
    assert_eq!(output(&mut rig, &id, b"hello\r\n$ "), []);
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", json!({"terminalId": id})),
        Ok(json!({}))
    );
    let find = json!({"terminalId": id, "find": {"type": "query", "text": "hello"}});
    assert!(rig.call(2, "_ai.localix/terminals/find", find).is_ok());
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/detach", json!({"terminalId": id})),
        Ok(json!({}))
    );
    rig.flush();
    let frames = rig.frames.len();
    let said = rig
        .call(
            1,
            "_ai.localix/terminals/snapshot",
            json!({"terminalId": id}),
        )
        .unwrap();
    let frame: TerminalFrame = serde_json::from_value(said["frame"].clone()).unwrap();
    assert!(frame.full && frame.matches.is_none() && frame.found.is_none());
    let mut seen = Seen::default();
    seen.apply(&frame);
    assert_eq!(
        seen.rows,
        rig.seen[&(2, id.clone())].rows,
        "the screen the viewer has"
    );
    assert_eq!(rig.frames.len(), frames, "nobody is sent a frame by it");
    assert_eq!(output(&mut rig, &id, b"world"), []);
    rig.flush();
    let last = rig.frames.last().unwrap();
    assert!(!last.full, "a viewer is sent only what changed after it");
    assert_eq!(
        rig.seen[&(2, id.clone())].found,
        Some((1, 1)),
        "its find stays"
    );
    let refused = rig.call(
        STRANGER,
        "_ai.localix/terminals/snapshot",
        json!({"terminalId": id}),
    );
    assert_eq!(refused, Err(-32003));
}

#[test]
fn a_wait_for_a_text_is_met_when_it_shows_and_at_once_when_it_is_there() {
    let (mut rig, id) = opened(20);
    let ready = json!({"kind": "text", "text": "ready"});
    assert_eq!(wait(&mut rig, &id, &ready, 1000), []);
    assert_eq!(output(&mut rig, &id, b"not yet\r\nrea"), []);
    assert_eq!(output(&mut rig, &id, b"dy\r\n"), [Ok(json!({"met": true}))]);
    assert_eq!(
        wait(&mut rig, &id, &ready, 1000),
        [Ok(json!({"met": true}))]
    );
    assert_eq!(rig.flush_answers(), [], "a wait met is not answered again");
    let later = json!({"kind": "text", "text": "later"});
    assert_eq!(wait(&mut rig, &id, &later, 50), []);
    assert_eq!(
        rig.flush_answers(),
        [Ok(json!({"met": false}))],
        "its time ran out"
    );
}

#[test]
fn a_wait_for_a_prompt_or_a_commands_end_follows_the_shells_marks() {
    let (mut rig, id) = opened(20);
    assert_eq!(wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000), []);
    assert_eq!(
        wait(&mut rig, &id, &json!({"kind": "commandEnded"}), 1000),
        []
    );
    let prompt = output(&mut rig, &id, b"\x1b]133;A\x07$ ");
    assert_eq!(prompt, [Ok(json!({"met": true}))]);
    assert_eq!(output(&mut rig, &id, b"\x1b]133;C\x07out\r\n"), []);
    let ended = output(&mut rig, &id, b"\x1b]133;D;3\x07");
    assert_eq!(ended, [Ok(json!({"met": true, "exit": 3}))]);
    let next = wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000);
    assert_eq!(
        next,
        [],
        "a prompt gone by does not meet a wait begun after it"
    );
    let stranger = json!({"terminalId": id, "for": {"kind": "prompt"}, "timeoutMs": 10});
    let refused = rig.send(STRANGER, "_ai.localix/terminals/wait", stranger);
    assert_eq!(refused, [Err(-32003)]);
}

#[test]
fn the_programs_end_meets_a_wait_for_it_and_ends_every_other() {
    let (mut rig, id) = opened(20);
    assert_eq!(
        wait(&mut rig, &id, &json!({"kind": "text", "text": "x!"}), 1000),
        []
    );
    assert_eq!(wait(&mut rig, &id, &json!({"kind": "exited"}), 1000), []);
    let ended = Ended {
        code: Some(2),
        signal: None,
        stopped: false,
    };
    rig.terminals
        .heard(&mut rig.world, &id, TerminalEvent::Exited(ended));
    let answers = rig.settle();
    assert_eq!(
        answers,
        [
            Ok(json!({"met": false})),
            Ok(json!({"met": true, "exit": 2}))
        ]
    );
    assert_eq!(rig.flush_answers(), [], "their deadlines went with them");
    let exited = wait(&mut rig, &id, &json!({"kind": "exited"}), 1000);
    assert_eq!(
        exited,
        [Ok(json!({"met": true, "exit": 2}))],
        "at once once it ended"
    );
    let prompt = wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000);
    assert_eq!(
        prompt,
        [Ok(json!({"met": false}))],
        "nothing more will come"
    );
}

#[test]
fn waits_are_bounded_and_go_with_their_connection() {
    let (mut rig, id) = opened(20);
    for _ in 0..64 {
        assert_eq!(wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000), []);
    }
    assert_eq!(
        wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000),
        [Err(-32602)]
    );
    rig.terminals.closed(&mut rig.world, ConnId::new(1));
    assert_eq!(rig.settle(), []);
    assert_eq!(rig.flush_answers(), [], "a caller gone is answered nothing");
    assert_eq!(
        wait(&mut rig, &id, &json!({"kind": "prompt"}), 1000),
        [],
        "room again"
    );
}
