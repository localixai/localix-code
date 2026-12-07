//! A daemon's terminal as a view uses it, against a stand-in `serve`: opened and attached, its
//! screen drawn, the person's keys, pointer, wheel, focus and size told, the viewer's own
//! selection, copy, find, links and scrolling asked, and closed when the view lets it go.

use std::sync::Arc;
use std::sync::mpsc::sync_channel;
use std::time::Duration;

use serde_json::{Value, json};

use super::super::fake::{Fake, Script, answer, notify};
use super::DaemonSurface;
use crate::surface::{
    Button, CellPixels, Count, FindStep, Frame, Geometry, Key, KeyCode, Mods, Mouse, MouseAction,
    Routed, ScrollTo, Span, Surface,
};
use crate::terminal::daemon::Client;
use crate::terminal::daemon::wire::{
    ATTACH, CLOSE, COPY, FIND, FRAME, INPUT, LINK_AT, OPEN, RESIZE, SCROLL_TO, SELECT,
};

/// A serve whose terminal shows `text` on its first row, the mouse `taken` by its program or not.
fn showing(text: &'static str, taken: bool) -> Script {
    Arc::new(move |message: &Value| match message["method"].as_str() {
        Some(OPEN) => vec![answer(message, json!({ "terminalId": "t-7" }))],
        Some(ATTACH) => vec![
            answer(message, json!({})),
            notify(
                FRAME,
                json!({ "terminalId": "t-7", "cols": 40, "rows": 2, "full": true,
                "styles": [], "lines": [{ "id": 1, "y": 0, "spans": [{ "x": 0, "text": text }] },
                    { "id": 2, "y": 1, "spans": [] }],
                "cursor": { "x": 2, "y": 0, "shape": "block", "blinking": false }, "alternate": false,
                "mouseTaken": taken, "scroll": { "total": 2, "offset": 0, "len": 2 } }),
            ),
        ],
        Some(COPY) => vec![answer(message, json!({ "text": "README.md" }))],
        Some(FIND) if message["params"]["find"]["type"] == "close" => {
            vec![answer(message, json!({ "at": 0, "total": 0 }))]
        }
        Some(FIND) => vec![answer(message, json!({ "at": 1, "total": 2 }))],
        Some(LINK_AT) if message["params"]["x"] == 0 => vec![answer(message, json!({}))],
        Some(LINK_AT) => vec![answer(message, json!({ "uri": "https://example.com" }))],
        _ => vec![answer(message, json!({}))],
    })
}

fn script() -> Script {
    showing("$ ", false)
}

fn opened(fake: &Fake) -> DaemonSurface {
    let client = Client::new(fake.socket.clone(), Arc::new(|| Err("none".into())));
    let surface = DaemonSurface::open(&client, std::path::Path::new("/"), (8, 1)).unwrap();
    // Its first frame drawn, so what the pointer does is read against it.
    let (woken, wakes) = sync_channel(1);
    surface.on_changed(move || {
        let _ = woken.try_send(());
    });
    let mut drawn = Frame::default();
    while !surface.frame(&mut drawn, false) {
        wakes.recv_timeout(Duration::from_secs(2)).unwrap();
    }
    surface
}

/// Cells of 10 by 20 pixels, no gutter.
const GEOMETRY: Geometry = Geometry {
    width: 400,
    height: 40,
    cell_width: 10,
    cell_height: 20,
    pad_top: 0,
    pad_bottom: 0,
    pad_left: 0,
    pad_right: 0,
};

fn pointer(x: u16, y: u16, action: MouseAction, ms: u64) -> Mouse {
    Mouse {
        x: f32::from(x) * 10.0 + 5.0,
        y: f32::from(y) * 20.0 + 10.0,
        button: Some(Button::Left),
        action,
        mods: Mods::default(),
        time_ns: ms * 1_000_000,
    }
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
    // The frame came with the attach's answer and was drawn as it was opened.
    let _ = wakes.recv_timeout(Duration::from_millis(50));
    let mut drawn = Frame::default();
    assert!(surface.frame(&mut drawn, true));
    assert_eq!(drawn.rows[0].text, "$ ");
    assert_eq!(drawn.cursor.at, Some((2, 0)));
    assert_eq!(
        surface.reader_text(),
        "$\n",
        "a line a row, the blank one too"
    );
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

#[test]
fn the_pointer_goes_to_a_program_that_takes_the_mouse_and_else_selects() {
    let fake = Fake::new(showing("$ vim", true));
    let surface = opened(&fake);
    let routed = surface.mouse(&pointer(3, 1, MouseAction::Press, 0), &GEOMETRY);
    assert_eq!(routed, Routed::Program);
    let told = &fake.sent(INPUT, 1)[0]["params"]["events"][0];
    assert_eq!(
        told,
        &json!({ "type": "mouse", "action": "press", "button": "left", "x": 3, "y": 1 })
    );
    let fake = Fake::new(showing("$ ls", false));
    let surface = opened(&fake);
    surface.mouse(&pointer(0, 0, MouseAction::Press, 0), &GEOMETRY);
    let routed = surface.mouse(&pointer(3, 0, MouseAction::Motion, 20), &GEOMETRY);
    assert_eq!(routed, Routed::Selection { scroll: None });
    let selects: Vec<Value> = (fake.sent(SELECT, 2).iter())
        .map(|m| m["params"]["select"].clone())
        .collect();
    assert_eq!(
        selects,
        [
            json!({ "action": "start", "x": 0, "y": 0 }),
            json!({ "action": "extend", "x": 3, "y": 0 })
        ]
    );
}

#[test]
fn the_selection_copy_find_and_links_are_the_viewers_own_and_asked_of_the_daemon() {
    let fake = Fake::new(showing("see https://example.com now", false));
    let surface = opened(&fake);
    surface.select_all();
    assert_eq!(
        fake.sent(SELECT, 1)[0]["params"]["select"],
        json!({ "action": "all" })
    );
    assert_eq!(surface.copy().as_deref(), Some("README.md"));
    assert_eq!(fake.sent(COPY, 1)[0]["params"]["terminalId"], "t-7");
    let found = Count { at: 1, total: 2 };
    assert_eq!(surface.find(&FindStep::Needle("src".into())), found);
    assert_eq!(
        surface.find(&FindStep::Again),
        found,
        "a recount is the daemon's, as output comes"
    );
    assert_eq!(
        surface.find(&FindStep::Needle(String::new())),
        Count::default()
    );
    let finds: Vec<Value> = (fake.sent(FIND, 2).iter())
        .map(|m| m["params"]["find"].clone())
        .collect();
    assert_eq!(
        finds,
        [
            json!({ "type": "query", "text": "src" }),
            json!({ "type": "close" })
        ]
    );
    let link = surface.link_at(9, 0).unwrap();
    assert_eq!(link.uri, "https://example.com");
    assert_eq!(
        link.spans,
        [Span {
            y: 0,
            from: 4,
            to: 22
        }],
        "the address where it is written"
    );
    assert_eq!((fake.sent(LINK_AT, 1)[0]["params"]["x"].as_u64()), Some(9));
    assert_eq!(surface.link_at(0, 0), None);
}

#[test]
fn the_wheel_focus_and_scrolling_are_told_as_the_contract_names_them() {
    let fake = Fake::new(script());
    let surface = opened(&fake);
    surface.wheel(2, &pointer(1, 1, MouseAction::Motion, 0), &GEOMETRY);
    surface.focus(true);
    let events: Vec<Value> = (fake.sent(INPUT, 2).iter())
        .map(|m| m["params"]["events"][0].clone())
        .collect();
    assert_eq!(
        events,
        [
            json!({ "type": "wheel", "by": -2, "x": 1, "y": 1 }),
            json!({ "type": "focus", "on": true })
        ]
    );
    surface.scroll_to(ScrollTo::Top);
    surface.scroll_to(ScrollTo::Row(5));
    surface.scroll_to(ScrollTo::Bottom);
    let rows: Vec<Value> = (fake.sent(SCROLL_TO, 3).iter())
        .map(|m| m["params"]["row"].clone())
        .collect();
    assert_eq!(rows, [json!(0), json!(5), Value::Null]);
}
