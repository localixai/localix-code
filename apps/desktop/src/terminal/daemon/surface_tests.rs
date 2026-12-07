//! A daemon's terminal as a view uses it, against a stand-in `serve`: opened and attached, its
//! screen drawn, the person's keys and size told, and closed when the view lets it go.

use std::sync::Arc;
use std::sync::mpsc::sync_channel;
use std::time::Duration;

use serde_json::{Value, json};

use super::super::fake::{Fake, Script, answer, notify};
use super::DaemonSurface;
use crate::surface::{CellPixels, Frame, Key, KeyCode, Mods, Surface};
use crate::terminal::daemon::Client;
use crate::terminal::daemon::wire::{ATTACH, CLOSE, FRAME, INPUT, OPEN, RESIZE};

fn script() -> Script {
    Arc::new(|message: &Value| match message["method"].as_str() {
        Some(OPEN) => vec![answer(message, json!({ "terminalId": "t-7" }))],
        Some(ATTACH) => vec![
            answer(message, json!({})),
            notify(
                FRAME,
                json!({ "terminalId": "t-7", "cols": 8, "rows": 1, "full": true,
                "styles": [], "lines": [{ "id": 1, "y": 0, "spans": [{ "x": 0, "text": "$ " }] }],
                "cursor": { "x": 2, "y": 0, "shape": "block", "blinking": false }, "alternate": false,
                "scroll": { "total": 1, "offset": 0, "len": 1 } }),
            ),
        ],
        _ => vec![answer(message, json!({}))],
    })
}

fn opened(fake: &Fake) -> DaemonSurface {
    let client = Client::new(fake.socket.clone(), Arc::new(|| Err("none".into())));
    DaemonSurface::open(&client, std::path::Path::new("/"), (8, 1)).unwrap()
}

#[test]
fn a_shell_is_opened_in_its_folder_at_its_size_and_its_screen_drawn() {
    let fake = Fake::new(script());
    let surface = opened(&fake);
    let (woken, wakes) = sync_channel(1);
    surface.on_changed(move || {
        let _ = woken.try_send(());
    });
    let open = &fake.sent(OPEN, 1)[0]["params"];
    assert_eq!(open["source"]["kind"], "shell");
    assert_eq!(
        (
            open["cwd"].as_str(),
            open["cols"].as_u64(),
            open["rows"].as_u64()
        ),
        (Some("/"), Some(8), Some(1))
    );
    assert_eq!(surface.id(), "t-7");
    // The frame came with the attach's answer; drawn before or after the wake was set.
    let _ = wakes.recv_timeout(Duration::from_millis(200));
    let mut drawn = Frame::default();
    assert!(surface.frame(&mut drawn, false));
    assert_eq!(drawn.rows[0].text, "$ ");
    assert_eq!(drawn.cursor.at, Some((2, 0)));
    assert_eq!(surface.reader_text(), "$");
}

#[test]
fn keys_text_and_a_paste_are_told_as_input_and_a_size_once() {
    let fake = Fake::new(script());
    let surface = opened(&fake);
    let mut ctrl_c = Key {
        code: KeyCode::Letter(b'c'),
        mods: Mods(Mods::CTRL),
        text: "\x03".into(),
        ..Key::default()
    };
    ctrl_c.unshifted = Some('c');
    assert!(surface.key(&ctrl_c));
    surface.text("é");
    surface.paste("ls\n");
    let inputs = fake.sent(INPUT, 3);
    let events: Vec<&Value> = inputs.iter().map(|m| &m["params"]["events"][0]).collect();
    assert_eq!(
        events[0],
        &json!({ "type": "key", "code": "KeyC", "text": "c", "mods": { "ctrl": true } })
    );
    assert_eq!(events[1], &json!({ "type": "text", "text": "é" }));
    assert_eq!(events[2], &json!({ "type": "paste", "text": "ls\n" }));
    let cell = CellPixels::default();
    surface.resize(8, 1, cell);
    surface.resize(100, 30, cell);
    surface.resize(100, 30, cell);
    let resizes = fake.sent(RESIZE, 2);
    assert_eq!(
        resizes.len(),
        1,
        "the size it opened at, and a size told twice, are told once"
    );
    assert_eq!(
        (
            resizes[0]["params"]["cols"].as_u64(),
            resizes[0]["params"]["rows"].as_u64()
        ),
        (Some(100), Some(30))
    );
}

#[test]
fn a_terminal_let_go_of_is_closed() {
    let fake = Fake::new(script());
    drop(opened(&fake));
    let closed = fake.sent(CLOSE, 1);
    assert_eq!(closed[0]["params"]["terminalId"], "t-7");
}
