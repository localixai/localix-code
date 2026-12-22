//! A terminal's screen fed what a program could write (V5, P5): the engine behind `vt`'s port is
//! the one place `unsafe` lives, and every byte a program in a terminal prints reaches it. The
//! input is read as a script: a size, then steps that feed bytes in pieces at moments that move
//! on, draw a frame, resize, scroll and encode a key. Nothing panics or crashes, and every frame
//! drawn has the screen's size: as many rows as it has lines, each as many cells as it has
//! columns, its cursor inside it.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_contracts::time::Now;
use localixd_vt::{
    CellPixels, Engine, Frame, Ghostty, Key, KeyCode, Mods, OptionMeta, ScrollTo, View,
};

/// The W3C codes a key step picks from: letters, digits, the ones with escape sequences.
const CODES: &[&str] = &[
    "KeyA",
    "KeyZ",
    "Digit1",
    "Enter",
    "Escape",
    "Backspace",
    "Tab",
    "ArrowUp",
    "ArrowLeft",
    "Home",
    "PageDown",
    "Delete",
    "F1",
    "F12",
    "Numpad5",
    "Space",
    "Minus",
    "Unknown",
];

/// A size step's rows or columns: 1 to 300, never 0 (which the engine refuses).
fn cells(byte: u8) -> u16 {
    u16::from(byte).saturating_add(1).min(300)
}

/// There are as many rows as the screen has lines; a row that changed has the screen's width
/// of cells, and one that did not has the width or none (a frame copies only what changed,
/// and the cursor's row); the cursor, when shown, is inside the screen.
fn whole(frame: &Frame, (rows, columns): (u16, u16)) {
    assert_eq!((frame.lines, frame.columns), (rows, columns));
    assert_eq!(frame.rows.len(), usize::from(rows));
    for row in &frame.rows {
        let len = row.cells.len();
        if row.dirty {
            assert_eq!(len, usize::from(columns), "a changed row {}", row.y);
        } else {
            assert!(
                len == 0 || len == usize::from(columns),
                "row {} has {len}",
                row.y
            );
        }
    }
    if let Some((x, y)) = frame.cursor.at {
        assert!(
            x < columns && y < rows,
            "the cursor at {x},{y} of {columns}x{rows}"
        );
    }
}

fuzz_target!(|data: &[u8]| {
    let [rows, columns, script @ ..] = data else {
        return;
    };
    let Ok(mut screen) = Ghostty::new(cells(*rows), cells(*columns)) else {
        return;
    };
    let Ok(mut view) = screen.view() else {
        return;
    };
    let mut frame = Frame::default();
    let mut now = 0_u64;
    let mut at = 0;
    while let Some(&step) = script.get(at) {
        at += 1;
        match step % 6 {
            // Feed the next up to 64 bytes, as one read of the program's output.
            0 | 1 => {
                let len = usize::from(script.get(at).copied().unwrap_or(0) % 64);
                let end = (at + 1 + len).min(script.len());
                let bytes = script.get(at + 1..end).unwrap_or(&[]);
                now = now.saturating_add(u64::from(step));
                screen.feed(bytes, Now::from_millis(now));
                at = end;
            }
            2 => {
                if view.frame(&screen, &mut frame, step & 0x80 != 0) {
                    whole(&frame, screen.size());
                }
            }
            3 => {
                let (r, c) = (script.get(at), script.get(at + 1));
                at += 2;
                let size = (
                    cells(r.copied().unwrap_or(0)),
                    cells(c.copied().unwrap_or(0)),
                );
                // A refused size leaves the screen as it was.
                let _kept = screen.resize(size.0, size.1, CellPixels::default());
            }
            4 => {
                let by = i8::from_ne_bytes([script.get(at).copied().unwrap_or(0)]);
                at += 1;
                let top = screen.scrollbar().offset.saturating_add_signed(by.into());
                screen.scroll_to(ScrollTo::Row(top));
            }
            _ => {
                let pick = script.get(at).copied().unwrap_or(0);
                at += 1;
                let code = CODES[usize::from(pick) % CODES.len()];
                let key = Key {
                    code: KeyCode::from_w3c(code),
                    mods: Mods(u16::from(step >> 3) & 0x0f),
                    text: char::from(b'a' + pick % 26).to_string(),
                    ..Key::default()
                };
                let _sent = screen.encode_key(&key, OptionMeta::default());
            }
        }
    }
    if view.frame(&screen, &mut frame, true) {
        whole(&frame, screen.size());
    }
    let _text = screen.text();
});
