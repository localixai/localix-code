//! What a program says beyond its screen reaches the connections that view its terminal: its
//! title, its shell's folder, the bell, a note, its status records, its shell's steps and the
//! process in front of it to every viewer that may reach it, kept for `list`; a copy for the clipboard to the one viewer whose
//! view has the keyboard and to no other (S1); a device that may not reach it hears nothing.

use localixd_contracts::ext::terminal_events::{FOREGROUND_ARG, FOREGROUND_ARGS};
use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::Rig;
use crate::input::Ended;
use crate::io::{Bytes, Foreground, TerminalEvent};

/// A rig with one shell terminal opened by connection 1 and attached by connection 2.
fn opened() -> (Rig, TerminalId) {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    let attach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", attach),
        Ok(json!({}))
    );
    rig.flush();
    (rig, id)
}

fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    assert_eq!(rig.settle(), Vec::new());
}

fn input(rig: &mut Rig, conn: u64, id: &TerminalId, events: &Value) {
    let params = json!({"terminalId": id, "events": events});
    assert_eq!(
        rig.call(conn, "_ai.localix/terminals/input", params),
        Ok(json!({}))
    );
}

/// What `conn` heard of the program since the last time, as `(method's last word, params)`.
fn heard(rig: &mut Rig, conn: u64) -> Vec<(String, Value)> {
    let (theirs, rest) = std::mem::take(&mut rig.events)
        .into_iter()
        .partition(|(to, ..)| *to == conn);
    rig.events = rest;
    (theirs.into_iter())
        .map(|(_, method, mut params)| {
            params.as_object_mut().unwrap().remove("terminalId");
            let name = method.rsplit('/').next().unwrap().to_owned();
            (name, params)
        })
        .collect()
}

fn listed(rig: &mut Rig) -> Value {
    let list = rig
        .call(1, "_ai.localix/terminals/list", json!({}))
        .unwrap();
    list["terminals"][0].clone()
}

#[test]
fn a_title_a_folder_a_bell_and_a_note_reach_every_viewer_and_last_in_the_list() {
    let (mut rig, id) = opened();
    output(
        &mut rig,
        &id,
        b"\x1b]2;build\x07\x1b]7;file://box/w/a%20b\x07",
    );
    output(
        &mut rig,
        &id,
        b"\x07\x1b]777;notify;Agent;Done\x07\x1b]2;build\x07",
    );
    let expected = vec![
        ("title".to_owned(), json!({"title": "build"})),
        ("folder".to_owned(), json!({"folder": "/w/a b"})),
        ("bell".to_owned(), json!({})),
        (
            "notice".to_owned(),
            json!({"title": "Agent", "body": "Done"}),
        ),
    ];
    assert_eq!(
        heard(&mut rig, 1),
        expected,
        "a title told again is not news"
    );
    assert_eq!(heard(&mut rig, 2), expected);
    let entry = listed(&mut rig);
    assert_eq!(
        (&entry["title"], &entry["folder"]),
        (&json!("build"), &json!("/w/a b"))
    );
    output(&mut rig, &id, b"\x1bc");
    let reset = vec![
        ("title".to_owned(), json!({"title": ""})),
        ("folder".to_owned(), json!({})),
    ];
    assert_eq!(heard(&mut rig, 1), reset, "a reset takes them");
    let entry = listed(&mut rig);
    assert!(entry.get("title").is_none() && entry.get("folder").is_none());
}

#[test]
fn a_copy_reaches_only_the_view_that_has_the_keyboard() {
    let (mut rig, id) = opened();
    let copy = format!(
        "\x1b]52;c;{}\x07",
        localixd_contracts::wire::base64::encode(b"secret")
    );
    output(&mut rig, &id, copy.as_bytes());
    assert_eq!(
        (heard(&mut rig, 1), heard(&mut rig, 2)),
        (vec![], vec![]),
        "no view in focus"
    );
    input(&mut rig, 2, &id, &json!([{"type": "focus", "on": true}]));
    output(&mut rig, &id, copy.as_bytes());
    assert_eq!(heard(&mut rig, 1), vec![]);
    assert_eq!(
        heard(&mut rig, 2),
        vec![("clipboard".to_owned(), json!({"text": "secret"}))]
    );
    input(&mut rig, 1, &id, &json!([{"type": "focus", "on": true}]));
    output(&mut rig, &id, copy.as_bytes());
    assert_eq!(
        (heard(&mut rig, 1).len(), heard(&mut rig, 2).len()),
        (1, 0),
        "the last focus"
    );
    input(&mut rig, 1, &id, &json!([{"type": "focus", "on": false}]));
    output(&mut rig, &id, copy.as_bytes());
    assert_eq!(heard(&mut rig, 1), vec![], "focus lost");
    input(&mut rig, 2, &id, &json!([{"type": "focus", "on": true}]));
    let detach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/detach", detach),
        Ok(json!({}))
    );
    output(&mut rig, &id, copy.as_bytes());
    assert_eq!(
        heard(&mut rig, 2),
        vec![],
        "a view that went takes the keyboard with it"
    );
}

#[test]
fn a_device_that_may_not_reach_the_terminal_hears_none_of_it() {
    let (mut rig, id) = opened();
    let attach = json!({"terminalId": id});
    assert!(
        rig.call(super::rig::STRANGER, "_ai.localix/terminals/attach", attach)
            .is_err()
    );
    output(&mut rig, &id, b"\x1b]2;t\x07\x07");
    assert_eq!(heard(&mut rig, super::rig::STRANGER), vec![]);
}

#[test]
fn the_shells_steps_are_told_once_per_command() {
    let (mut rig, id) = opened();
    output(&mut rig, &id, b"\x1b]133;D;0\x07\x1b]133;A\x07$ ");
    output(
        &mut rig,
        &id,
        b"\x1b]133;C\x07\x1b]133;C\x07out\r\n\x1b]133;D;3\x07\x1b]133;A\x07",
    );
    let step = |step: &str| ("step".to_owned(), json!({"step": step}));
    let ended = (
        "step".to_owned(),
        json!({"step": "commandEnded", "exit": 3, "ranMs": 0}),
    );
    assert_eq!(
        heard(&mut rig, 2),
        vec![
            step("prompt"),
            step("commandStarted"),
            ended,
            step("prompt")
        ]
    );
}

#[test]
fn status_records_are_kept_and_go_when_they_are_over_or_seen() {
    let (mut rig, id) = opened();
    let report = |fields: &str| format!("\x1b]7501;{fields}\x1b\\").into_bytes();
    output(
        &mut rig,
        &id,
        &report("state=working:app=cargo:progress=30"),
    );
    output(&mut rig, &id, &report("id=test:state=done"));
    let both = json!({"status": [
        {"state": "working", "app": "cargo", "progress": 30},
        {"id": "test", "state": "done", "app": "cargo"},
    ]});
    assert_eq!(
        heard(&mut rig, 1).last(),
        Some(&("status".to_owned(), both.clone()))
    );
    assert_eq!(listed(&mut rig)["status"], both["status"]);
    output(&mut rig, &id, b"\x1b]133;A\x07");
    let done = json!({"status": [{"id": "test", "state": "done"}]});
    assert_eq!(
        heard(&mut rig, 1)[0],
        ("status".to_owned(), done),
        "a prompt ends the work"
    );
    input(&mut rig, 2, &id, &json!([{"type": "text", "text": "x"}]));
    assert_eq!(
        heard(&mut rig, 1),
        vec![("status".to_owned(), json!({"status": []}))]
    );
    output(&mut rig, &id, &report("state=blocked:kind=auth"));
    let _ = heard(&mut rig, 1);
    let ended = TerminalEvent::Exited(Ended {
        code: Some(0),
        signal: None,
        stopped: false,
    });
    rig.terminals.heard(&mut rig.world, &id, ended);
    assert_eq!(rig.settle(), Vec::new());
    let heard = heard(&mut rig, 1);
    assert_eq!(
        heard,
        vec![("status".to_owned(), json!({"status": []}))],
        "its end too"
    );
    assert!(listed(&mut rig).get("status").is_none());
}

#[test]
fn the_process_in_front_reaches_every_viewer_bounded_and_lasts_until_the_end() {
    let (mut rig, id) = opened();
    let front = |argv: Vec<String>| {
        let front = Foreground {
            pid: 42,
            argv,
            cwd: Some("/w".to_owned()),
            typing: None,
        };
        TerminalEvent::Foreground(front)
    };
    let vim = || vec!["vim".to_owned(), "README.md".to_owned()];
    rig.terminals.heard(&mut rig.world, &id, front(vim()));
    rig.terminals.heard(&mut rig.world, &id, front(vim()));
    assert_eq!(rig.settle(), Vec::new());
    let told = json!({"foreground": {"pid": 42, "argv": ["vim", "README.md"], "cwd": "/w"}});
    let once = vec![("foreground".to_owned(), told.clone())];
    assert_eq!(
        heard(&mut rig, 1),
        once,
        "the same process told again is not news"
    );
    assert_eq!(heard(&mut rig, 2), once);
    assert_eq!(listed(&mut rig)["foreground"], told["foreground"]);
    let long: Vec<String> = (0..100)
        .map(|n| format!("{n}{}", "é".repeat(600)))
        .collect();
    rig.terminals.heard(&mut rig.world, &id, front(long));
    assert_eq!(rig.settle(), Vec::new());
    let heard = heard(&mut rig, 1);
    let argv = heard[0].1["foreground"]["argv"].as_array().unwrap();
    assert_eq!(argv.len(), FOREGROUND_ARGS);
    assert!(
        argv.iter()
            .all(|arg| arg.as_str().unwrap().len() <= FOREGROUND_ARG)
    );
    assert_eq!(
        argv[0].as_str().unwrap().len(),
        FOREGROUND_ARG - 1,
        "at a character's start"
    );
    let ended = TerminalEvent::Exited(Ended {
        code: Some(0),
        signal: None,
        stopped: false,
    });
    rig.terminals.heard(&mut rig.world, &id, ended);
    assert_eq!(rig.settle(), Vec::new());
    assert!(
        listed(&mut rig).get("foreground").is_none(),
        "nothing is in front of an end"
    );
}
