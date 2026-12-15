//! What an agent at a terminal reaches beyond typing and reading: a command line run as the
//! plain shell runs one, with the variables it gives or the base set, and the terminal's own on
//! top; a screen restored faint before the program writes; a cell's size in pixels for the
//! PTY; its history cleared, the screen kept and every viewer sent it whole; a line read unseen
//! told and listed; and the terminal a process runs in, only one the device may reach (S1).
//! The settled wait is `settled.rs`'s.

use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::{Rig, STRANGER};
use crate::io::{Bytes, Foreground, TerminalCall, TerminalEvent, Typing};

/// Opens a terminal of `source` from connection 1, with the params `rest` adds: its id, or the
/// error's code.
pub(super) fn open(rig: &mut Rig, source: &Value, rest: &Value) -> Result<TerminalId, i32> {
    let mut params = json!({"source": source, "cwd": "/w", "cols": 20, "rows": 4});
    if let (Some(params), Some(rest)) = (params.as_object_mut(), rest.as_object()) {
        params.extend(rest.clone());
    }
    let said = rig.call(1, "_ai.localix/terminals/open", params)?;
    rig.flush();
    let Ok(id) = serde_json::from_value(said["terminalId"].clone()) else {
        panic!("opened: {said}");
    };
    Ok(id)
}

fn opened_as(rig: &Rig) -> (Vec<String>, std::collections::BTreeMap<String, String>) {
    let Some(TerminalCall::Open(open)) = rig
        .pty
        .iter()
        .rev()
        .find(|call| matches!(call, TerminalCall::Open(_)))
    else {
        panic!("a PTY was opened");
    };
    (open.argv.clone(), open.env.clone())
}

pub(super) fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) -> Vec<Result<Value, i32>> {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    rig.settle()
}

fn screen(rig: &mut Rig, id: &TerminalId) -> Value {
    rig.call(1, "_ai.localix/terminals/text", json!({"terminalId": id}))
        .unwrap()["text"]
        .clone()
}

#[test]
fn a_command_line_runs_as_the_plain_shell_with_the_variables_given() {
    let mut rig = Rig::new();
    let shell = json!({"kind": "shell", "command": "make test"});
    let vars = json!({"env": [{"name": "PATH", "value": "/agent/bin"}, {"name": "NO_COLOR", "value": "1"}]});
    open(&mut rig, &shell, &vars).unwrap();
    let (argv, env) = opened_as(&rig);
    assert_eq!(argv, ["/bin/sh", "-c", "make test"]);
    assert_eq!(env.get("PATH").map(String::as_str), Some("/agent/bin"));
    assert_eq!(env.get("TERM").map(String::as_str), Some(localixd_vt::TERM));
    assert_eq!(
        env.get("TERM_PROGRAM").map(String::as_str),
        Some(localixd_vt::PROGRAM)
    );
    assert!(
        !env.contains_key("NO_COLOR"),
        "the terminal's own over what was given"
    );
    assert!(!env.contains_key("ZDOTDIR"), "a command line is not marked");
    // The person's shell: marked over what was given, their own ZDOTDIR handed along.
    let vars = json!({"env": [{"name": "ZDOTDIR", "value": "/own"}]});
    open(&mut rig, &json!({"kind": "shell"}), &vars).unwrap();
    let (argv, env) = opened_as(&rig);
    assert_eq!(argv, ["/bin/sh"]);
    assert_eq!(env.get("ZDOTDIR").map(String::as_str), Some("/marks"));
    assert_eq!(env.get("OWN_ZDOTDIR").map(String::as_str), Some("/own"));
    // Nothing given: the base set, marked.
    open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let env = opened_as(&rig).1;
    assert_eq!(env.get("ZDOTDIR").map(String::as_str), Some("/marks"));
    assert!(!env.contains_key("OWN_ZDOTDIR"));
    for (source, rest) in [
        (json!({"kind": "shell", "command": " "}), json!({})),
        (
            shell.clone(),
            json!({"env": [{"name": "A=B", "value": ""}]}),
        ),
        (
            shell,
            json!({"restore": "x".repeat(localixd_contracts::ext::terminals::RESTORE_MOST + 1)}),
        ),
    ] {
        assert_eq!(open(&mut rig, &source, &rest), Err(-32602));
    }
}

#[test]
fn what_is_restored_shows_faint_before_the_program_writes() {
    let mut rig = Rig::new();
    let id = open(
        &mut rig,
        &json!({"kind": "shell"}),
        &json!({"restore": "old\r\nlines"}),
    )
    .unwrap();
    assert_eq!(screen(&mut rig, &id), json!("old\nlines"));
    assert_eq!(output(&mut rig, &id, b"$ "), []);
    assert_eq!(screen(&mut rig, &id), json!("old\nlines\n$"));
}

#[test]
fn a_cell_size_said_reaches_the_pty_and_is_kept() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let sized = json!({"terminalId": id, "cols": 30, "rows": 5, "cellWidth": 8, "cellHeight": 17});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/resize", sized),
        Ok(json!({}))
    );
    let cells = json!({"terminalId": id, "cols": 40, "rows": 5});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/resize", cells),
        Ok(json!({}))
    );
    let told: Vec<_> = (rig.pty.iter())
        .filter_map(|call| match call {
            TerminalCall::Resize(_, size) => Some((size.cols, size.cell_width, size.cell_height)),
            TerminalCall::Open(_) | TerminalCall::Input(..) | TerminalCall::Close(_) => None,
        })
        .collect();
    assert_eq!(told, [(30, 8, 17), (40, 8, 17)]);
}

#[test]
fn clearing_takes_the_history_and_sends_every_viewer_the_screen() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let lines: Vec<String> = (1..=9).map(|n| format!("l{n}")).collect();
    let lines = format!("{}\r\n", lines.join("\r\n"));
    assert_eq!(output(&mut rig, &id, lines.as_bytes()), []);
    rig.flush();
    let frames = rig.frames.len();
    let clear = json!({"terminalId": id});
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/clear", clear.clone()),
        Ok(json!({}))
    );
    assert!(rig.frames.len() > frames, "the viewer was sent its screen");
    let history = json!({"terminalId": id, "from": "history"});
    let text = rig.call(1, "_ai.localix/terminals/text", history).unwrap();
    assert_eq!(text["text"], json!("l7\nl8\nl9"));
    assert_eq!(
        rig.call(STRANGER, "_ai.localix/terminals/clear", clear),
        Err(-32003)
    );
}

#[test]
fn a_line_read_unseen_is_told_once_and_listed() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    let typing = |shown| {
        let front = Foreground {
            pid: 7,
            argv: vec!["sudo".to_owned()],
            cwd: None,
            typing: Some(Typing {
                shown,
                by_line: true,
            }),
        };
        TerminalEvent::Foreground(front)
    };
    for shown in [false, false, true] {
        rig.terminals.heard(&mut rig.world, &id, typing(shown));
        rig.settle();
    }
    let told: Vec<_> = (rig.events.iter())
        .filter(|(_, method, _)| method == "_ai.localix/terminals/secret")
        .map(|(_, _, params)| params["reading"].clone())
        .collect();
    assert_eq!(told, [json!(true), json!(false)]);
    rig.terminals.heard(&mut rig.world, &id, typing(false));
    rig.settle();
    let list = rig
        .call(1, "_ai.localix/terminals/list", json!({}))
        .unwrap();
    assert_eq!(list["terminals"][0]["secret"], json!(true));
}

#[test]
fn a_process_finds_the_terminal_it_runs_in() {
    let mut rig = Rig::new();
    let id = open(&mut rig, &json!({"kind": "shell"}), &json!({})).unwrap();
    rig.terminals
        .heard(&mut rig.world, &id, TerminalEvent::Started(43));
    let of = |pid| json!({"pid": pid});
    // 4321's parents are 432, 43 and 4: 43 is the terminal's program.
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/ofProcess", of(4321)),
        Ok(json!({"terminalId": id}))
    );
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/ofProcess", of(43)),
        Ok(json!({"terminalId": id}))
    );
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/ofProcess", of(5)),
        Ok(json!({}))
    );
    assert_eq!(
        rig.call(STRANGER, "_ai.localix/terminals/ofProcess", of(4321)),
        Ok(json!({}))
    );
}
