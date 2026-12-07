//! The wire frame loses nothing a view draws (V1, seeded): the engine's frame of any output, put
//! on the wire, written as JSON, read back and decoded as a client decodes it (`client.rs`), is
//! the engine's frame again (every cell's text, width and look, palette entries by number; each
//! row's id, wrap and selection; the cursor, colours with the whole palette, scroll, the other
//! screen, the mouse, a find's marks). A partial frame drawn over the screen a client kept is the
//! engine's next frame drawn whole, and a row keeps its wire id while it keeps its engine id.

mod client;

use std::collections::BTreeMap;

use localixd_contracts::ext::terminal_frame::TerminalFrame;
use localixd_contracts::ids::TerminalId;
use localixd_contracts::time::Now;
use localixd_vt::{Engine, Frame, Ghostty, RowId, Span, View};
use proptest::prelude::*;

use self::client::{Drawn, Line, cell, decoded, empty};
use super::super::screen::{Ids, Screen, Told};

fn mark(span: Span) -> (u16, u16, u16) {
    (span.y, span.from, span.to)
}

/// The engine's full frame as a view draws it.
fn drawn(frame: &Frame) -> Drawn<RowId> {
    let lines = (frame.rows.iter())
        .map(|row| Line {
            id: row.id,
            wrapped: row.wrapped,
            selected: row.selected,
            cells: (row.cells.iter())
                .map(|c| cell(row.text_of(c), c.wide, c.style))
                .collect(),
        })
        .collect();
    let cursor = (frame.cursor.at).map(|at| {
        let c = frame.cursor;
        (at, c.shape, c.blinking, c.wide_tail)
    });
    let c = &frame.colors;
    Drawn {
        size: (frame.columns, frame.lines),
        lines,
        cursor,
        colors: (c.foreground, c.background, c.cursor, c.palette.to_vec()),
        scroll: (frame.scroll.total, frame.scroll.offset, frame.scroll.len),
        alternate: frame.alternate,
        mouse: frame.mouse_taken,
        matches: frame.matches.iter().copied().map(mark).collect(),
        current: frame.current.map(mark),
    }
}

/// `drawn` with its engine ids put as the wire ids they map to, each the same way every time.
fn with_wire_ids(
    drawn: Drawn<RowId>,
    map: &mut BTreeMap<RowId, u64>,
    wire: &Drawn<u64>,
) -> Drawn<u64> {
    let lines = (drawn.lines.into_iter().zip(&wire.lines))
        .map(|(line, said)| {
            let id = *map.entry(line.id).or_insert(said.id);
            Line {
                id,
                wrapped: line.wrapped,
                selected: line.selected,
                cells: line.cells,
            }
        })
        .collect();
    Drawn {
        lines,
        size: drawn.size,
        cursor: drawn.cursor,
        colors: drawn.colors,
        scroll: drawn.scroll,
        alternate: drawn.alternate,
        mouse: drawn.mouse,
        matches: drawn.matches,
        current: drawn.current,
    }
}

/// A frame through the wire and back: written, read as JSON, decoded over `kept`.
fn through(frame: &TerminalFrame, kept: Drawn<u64>) -> Drawn<u64> {
    let json = serde_json::to_string(frame).unwrap();
    let back: TerminalFrame = serde_json::from_str(&json).unwrap();
    assert_eq!(&back, frame, "read back as written");
    decoded(&back, Some(kept))
}

/// What a program writes, with what the lossless frame adds: palette colours and the palette set,
/// long lines that wrap, the mouse taken, cursor shapes, letters with marks.
fn written() -> impl Strategy<Value = Vec<u8>> {
    let piece = prop_oneof![
        "[a-z ]{1,40}".prop_map(String::into_bytes),
        Just(b"\r\n".to_vec()),
        Just("\u{6f22}\u{5b57}".as_bytes().to_vec()),
        Just("e\u{301}a\u{308}".as_bytes().to_vec()),
        Just(b"\x1b[31;1m".to_vec()),
        Just(b"\x1b[38;5;208m\x1b[48;5;17m".to_vec()),
        Just(b"\x1b[4:3m\x1b[58;5;99m".to_vec()),
        Just(b"\x1b[38;2;10;200;30m".to_vec()),
        Just(b"\x1b]4;1;rgb:12/34/56\x07".to_vec()),
        Just(b"\x1b[0m".to_vec()),
        Just(b"\x1b[2J\x1b[H".to_vec()),
        Just(b"\x1b[3;5H".to_vec()),
        Just(b"\x1b[?1049h".to_vec()),
        Just(b"\x1b[?1049l".to_vec()),
        Just(b"\x1b[?1000h".to_vec()),
        Just(b"\x1b[?1000l".to_vec()),
        Just(b"\x1b[5 q".to_vec()),
        Just(b"\x1b[?25l".to_vec()),
        Just(b"\x1b[?25h".to_vec()),
        proptest::collection::vec(any::<u8>(), 1..12),
    ];
    proptest::collection::vec(piece, 1..12).prop_map(|pieces| pieces.concat())
}

/// Marks a view lays over rows: a selection and a find's matches, any within the grid.
fn marked(frame: &mut Frame, seed: u64) {
    let (cols, rows) = (frame.columns.max(1), frame.lines.max(1));
    let pick = |n: u64, most: u16| u16::try_from(n % u64::from(most)).unwrap();
    for (n, row) in frame.rows.iter_mut().enumerate() {
        let n = seed.wrapping_mul(31).wrapping_add(n as u64);
        if n.is_multiple_of(3) {
            let from = pick(n, cols);
            row.selected = Some((from, from.max(pick(n / 7, cols))));
        }
    }
    let span = |n: u64| {
        let from = pick(n, cols);
        Span {
            y: pick(n / 5, rows),
            from,
            to: from.max(pick(n / 3, cols)),
        }
    };
    frame.matches = (0..seed % 4).map(|n| span(seed + n)).collect();
    frame.current = seed.is_multiple_of(2).then(|| span(seed / 2));
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(41),
        cases: 256,
        ..ProptestConfig::default()
    })]

    #[test]
    fn a_wire_frame_reads_back_as_the_engines_frame(
        first in written(),
        then in written(),
        cols in 2_u16..50,
        rows in 2_u16..14,
        seed in any::<u64>(),
    ) {
        let id = TerminalId::new("t".to_owned());
        let mut engine = Ghostty::new(rows, cols).unwrap();
        let mut view = Engine::view(&engine).unwrap();
        let (mut screen, mut ids, mut told) = (Screen::default(), Ids::default(), Told::default());
        let mut map = BTreeMap::new();
        let mut kept = empty();
        // Kept from one drawing to the next, as the core keeps it: a drawing with nothing new
        // leaves it as it was.
        let mut frame = Frame::default();
        for (n, bytes) in [first, then].into_iter().enumerate() {
            engine.feed(&bytes, Now::from_millis(0));
            engine.let_go_if_due(Now::from_millis(u64::MAX));
            view.frame(&engine, &mut frame, n == 0);
            marked(&mut frame, seed);
            let changed = screen.update(&frame, &mut ids);
            let only = (n > 0 && !changed.size).then_some(&changed.rows);
            let wire = screen.message(&id, only, &mut told, None).unwrap();
            kept = through(&wire, kept);
            // The engine's whole frame now, with the same marks, is what the client keeps.
            let mut whole = Frame::default();
            Engine::view(&engine).unwrap().frame(&engine, &mut whole, true);
            marked(&mut whole, seed);
            let engine_ids: Vec<RowId> = whole.rows.iter().map(|r| r.id).collect();
            prop_assert_eq!(engine_ids.len(), kept.lines.len());
            let want = with_wire_ids(drawn(&whole), &mut map, &kept);
            let wire_ids: std::collections::BTreeSet<u64> = map.values().copied().collect();
            prop_assert_eq!(wire_ids.len(), map.len(), "a wire id is never another row's");
            prop_assert_eq!(&kept, &want);
            let distinct: std::collections::BTreeSet<u64> = kept.lines.iter().map(|l| l.id).collect();
            prop_assert_eq!(distinct.len(), kept.lines.len(), "each row its own id");
        }
    }
}
