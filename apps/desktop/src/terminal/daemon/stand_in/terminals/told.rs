//! What a stand-in terminal tells its clients, as localixd's do: its screen as a frame, the
//! program in front where it changed, the shell's marks, and its end once; and what an input
//! event types into its program.

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::super::notify;
use super::super::program::Mark;
use super::Terminal;

/// What one input event types: text and pastes as they are, a key as a terminal encodes it;
/// focus and the pointer, nothing.
pub(super) fn typed(input: &Value) -> String {
    let text = input["text"].as_str().unwrap_or_default();
    match input["type"].as_str() {
        Some("text" | "paste") => return text.to_owned(),
        Some("key") => {}
        _ => return String::new(),
    }
    let ctrl = input["mods"]["ctrl"] == true;
    match input["code"].as_str().unwrap_or_default() {
        "Enter" => "\r".into(),
        "Backspace" => "\u{7f}".into(),
        "Tab" => "\t".into(),
        "Escape" => "\u{1b}".into(),
        _ if ctrl => (text.bytes().map(|byte| char::from(byte & 0x1f))).collect(),
        _ => text.to_owned(),
    }
}

/// What terminal `id` says now: its screen (every row of it, a full frame each time), its marks,
/// the program in front where it changed, and its end once.
pub(super) fn said(id: &str, terminal: &mut Terminal) -> Vec<Value> {
    let (cols, rows) = terminal.size;
    let (shown, (x, y)) = terminal.program.screen(rows);
    let total = terminal.program.text().lines().count().max(shown.len());
    let first = total.saturating_sub(shown.len());
    let lines: Vec<Value> = (0..rows)
        .map(|row| {
            let text = shown.get(row).map_or("", String::as_str);
            let spans = if text.is_empty() {
                json!([])
            } else {
                json!([{ "x": 0, "text": text }])
            };
            json!({ "id": first + row + 1, "y": row, "spans": spans })
        })
        .collect();
    let mut said = vec![];
    let screen = shown.join("\n");
    let track = &mut terminal.track;
    if screen != track.screen {
        track.changed_at = Instant::now();
        track.screen = screen;
    } else if !std::mem::take(&mut terminal.owed) {
        return rest(id, terminal, said);
    }
    terminal.owed = false;
    said.push(notify(
        "_ai.localix/terminals/frame",
        json!({
            "terminalId": id, "cols": cols, "rows": rows, "full": true, "lines": lines,
            "styles": [], "alternate": false,
            "cursor": { "x": x.min(cols), "y": y, "shape": "block", "blinking": false },
            "scroll": { "total": first + rows, "offset": first, "len": rows },
        }),
    ));
    rest(id, terminal, said)
}

/// What terminal `id` says after its screen: the program in front where it changed, the shell's
/// marks, and its end once.
fn rest(id: &str, terminal: &mut Terminal, mut said: Vec<Value>) -> Vec<Value> {
    let front = terminal.program.front();
    if terminal.front.as_ref() != Some(&front) {
        said.push(notify(
            "_ai.localix/terminals/foreground",
            json!({ "terminalId": id,
                "foreground": { "pid": front.0, "argv": front.1, "cwd": terminal.cwd } }),
        ));
        terminal.front = Some(front);
    }
    for mark in terminal.program.marks() {
        let track = &mut terminal.track;
        let (step, exit) = match mark {
            Mark::Prompt => ("prompt", None),
            Mark::Started => {
                track.started = Some(Instant::now());
                ("commandStarted", None)
            }
            Mark::Ended(exit) => {
                let took = track
                    .started
                    .take()
                    .map_or(Duration::ZERO, |at| at.elapsed());
                track.commands += 1;
                track.last = Some((exit, took));
                ("commandEnded", Some(exit))
            }
        };
        let step = json!({ "terminalId": id, "step": step, "exit": exit });
        said.push(notify("_ai.localix/terminals/step", step));
    }
    if let (Some(code), false) = (terminal.program.ended(), terminal.ended) {
        terminal.ended = true;
        said.push(notify(
            "_ai.localix/terminals/exited",
            json!({ "terminalId": id, "code": code }),
        ));
    }
    said
}
