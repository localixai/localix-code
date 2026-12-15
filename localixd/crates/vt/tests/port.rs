//! The port's own tests: what any engine behind `vt::Engine` must do, through the port alone. An
//! engine of another library is held to this file by naming it in `E`; nothing in it knows which
//! engine runs.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use localixd_contracts::time::Now;
use localixd_vt::{CellPixels, Engine, Frame, Key, KeyCode, Mods, OptionMeta, Row, View, Wide};
use proptest::prelude::*;

/// The engine under test.
type E = localixd_vt::Ghostty;

const T0: Now = Now::from_millis(0);

fn engine(rows: u16, columns: u16) -> E {
    match E::new(rows, columns) {
        Ok(engine) => engine,
        Err(why) => panic!("an engine: {why}"),
    }
}

fn key(code: KeyCode, text: &str) -> Key {
    Key {
        code,
        mods: Mods(0),
        text: text.to_owned(),
        ..Key::default()
    }
}

fn sent(engine: &mut E, key: &Key) -> String {
    String::from_utf8(engine.encode_key(key, OptionMeta::Off)).unwrap_or_default()
}

/// A row's text as a viewer draws it, cell by cell, a blank cell a space.
fn drawn(row: &Row) -> String {
    (row.cells.iter())
        .filter(|cell| cell.wide != Wide::Tail)
        .map(|cell| match row.text_of(cell) {
            "" => " ",
            text => text,
        })
        .collect::<String>()
        .trim_end()
        .to_owned()
}

#[test]
fn output_reads_as_the_screen_it_draws() {
    let mut engine = engine(4, 20);
    engine.feed(b"hello\r\nworld", T0);
    assert_eq!(engine.text(), "hello\nworld");
    assert_eq!(engine.cursor(), (2, 6), "row and column, from 1");
    assert_eq!(engine.size(), (4, 20));
}

/// A picker that draws its list again in place, as a sign-in program's does: the screen shows
/// its last drawing, not every one of them.
#[test]
fn a_picker_redrawn_in_place_shows_its_last_drawing() {
    let mut engine = engine(6, 30);
    engine.feed(b"\x1b[?25lProvider\r\n> OpenAI\r\n  Anthropic", T0);
    engine.feed(b"\x1b[1A\r\x1b[J  OpenAI\r\n> Anthropic", T0);
    assert_eq!(engine.text(), "Provider\n  OpenAI\n> Anthropic");
    assert!(!engine.cursor_visible());
}

#[test]
fn a_size_with_no_rows_or_columns_is_refused() {
    assert!(E::new(0, 10).is_err());
    assert!(E::new(10, 0).is_err());
    let mut engine = engine(4, 20);
    assert!(engine.resize(0, 20, CellPixels::default()).is_err());
    assert!(engine.resize(8, 40, CellPixels::default()).is_ok());
    assert_eq!(engine.size(), (8, 40));
}

#[test]
fn a_query_is_answered_to_the_program() {
    let mut engine = engine(4, 20);
    engine.feed(b"ab\x1b[6n", T0);
    assert_eq!(engine.replies(), b"\x1b[1;3R");
    assert!(engine.replies().is_empty(), "answered once");
}

#[test]
fn keys_are_sent_as_the_program_asked() {
    let mut engine = engine(4, 20);
    assert_eq!(sent(&mut engine, &key(KeyCode::Enter, "\r")), "\r");
    assert_eq!(sent(&mut engine, &key(KeyCode::ArrowUp, "")), "\x1b[A");
    engine.feed(b"\x1b[?1h", T0);
    assert!(engine.application_cursor());
    assert_eq!(sent(&mut engine, &key(KeyCode::ArrowUp, "")), "\x1bOA");
}

#[test]
fn a_paste_is_bracketed_when_asked_and_cannot_end_itself() {
    let mut engine = engine(4, 20);
    assert_eq!(engine.paste_bytes("ls"), b"ls");
    engine.feed(b"\x1b[?2004h", T0);
    assert!(engine.bracketed_paste());
    let pasted = String::from_utf8(engine.paste_bytes("a\x1b[201~b")).unwrap_or_default();
    assert!(pasted.starts_with("\x1b[200~") && pasted.ends_with("\x1b[201~"));
    assert_eq!(
        pasted.matches("\x1b[201~").count(),
        1,
        "the paste's own end only"
    );
}

#[test]
fn a_held_frame_waits_for_its_release_or_its_due_moment() {
    let mut engine = engine(4, 20);
    engine.feed(b"before\x1b[?2026h\x1b[H\x1b[2Jafter", T0);
    assert!(engine.synchronized());
    assert_eq!(engine.text(), "before", "the frame before stays drawn");
    let due = engine.hold_due();
    assert!(due.is_some_and(|due| due > T0));
    assert!(!engine.let_go_if_due(T0));
    assert!(due.is_some_and(|due| engine.let_go_if_due(due)));
    assert_eq!(engine.text(), "after");
    assert!(engine.hold_due().is_none());
}

#[test]
fn the_other_screen_is_left_as_it_was_found() {
    let mut engine = engine(4, 20);
    engine.feed(b"shell$ ", T0);
    engine.feed(b"\x1b[?1049h\x1b[H\x1b[2Jfull screen", T0);
    assert!(engine.alternate());
    assert_eq!(engine.text(), "full screen");
    engine.feed(b"\x1b[?1049l", T0);
    assert!(!engine.alternate());
    assert_eq!(engine.text(), "shell$");
}

/// A viewer is sent the whole screen first, then only what changed.
#[test]
fn a_view_sends_everything_once_then_only_what_changed() {
    let mut engine = engine(3, 10);
    engine.feed(b"one\r\ntwo", T0);
    let mut view = match engine.view() {
        Ok(view) => view,
        Err(why) => panic!("a view: {why}"),
    };
    let mut frame = Frame::default();
    assert!(view.frame(&engine, &mut frame, false));
    assert!(frame.full);
    assert_eq!((frame.columns, frame.lines), (10, 3));
    let rows: Vec<String> = frame.rows.iter().map(drawn).collect();
    assert_eq!(rows, ["one", "two", ""]);

    engine.feed(b"\r\nthree", T0);
    let mut next = Frame::default();
    view.frame(&engine, &mut next, false);
    assert!(!next.full);
    // The new row, and the one the cursor left; never a row that did not change.
    let dirty: Vec<String> = next
        .rows
        .iter()
        .filter(|row| row.dirty)
        .map(drawn)
        .collect();
    assert_eq!(dirty, ["two", "three"]);
}

/// A ground the program chose by its palette entry keeps the entry, so a client can draw it in
/// its own theme, as it draws a text colour; one chosen by value has none.
#[test]
fn a_ground_named_by_its_palette_entry_keeps_the_entry() {
    let mut engine = engine(2, 10);
    engine.feed(b"\x1b[41ma\x1b[48;5;200mb\x1b[48;2;1;2;3mc\x1b[0md", T0);
    let mut view = match engine.view() {
        Ok(view) => view,
        Err(why) => panic!("a view: {why}"),
    };
    let mut frame = Frame::default();
    assert!(view.frame(&engine, &mut frame, false));
    let row = &frame.rows[0];
    let grounds: Vec<(Option<u8>, bool)> = (row.cells.iter().take(4))
        .map(|cell| (cell.style.bg_index, cell.style.bg.is_some()))
        .collect();
    assert_eq!(
        grounds,
        [
            (Some(1), true),
            (Some(200), true),
            (None, true),
            (None, false)
        ]
    );
}

#[test]
fn two_views_of_one_engine_are_each_sent_the_screen_whole() {
    let mut engine = engine(2, 10);
    engine.feed(b"shared", T0);
    let mut first = engine.view().ok();
    let mut second = engine.view().ok();
    for view in [first.as_mut(), second.as_mut()] {
        let mut frame = Frame::default();
        assert!(view.is_some_and(|view| view.frame(&engine, &mut frame, false)));
        assert!(frame.full);
        assert_eq!(frame.rows.first().map(drawn).as_deref(), Some("shared"));
    }
}

#[test]
fn history_is_held_to_its_limit() {
    let mut engine = engine(24, 80);
    let line = format!("{}\r\n", "x".repeat(79));
    let before = engine.memory();
    for _ in 0..30 {
        engine.feed(line.repeat(1_000).as_bytes(), T0);
    }
    // 30,000 lines in, 10,000 kept at most: 16 MiB is the engine's most for history.
    assert!(
        engine.memory() < before + (24 << 20),
        "{} bytes",
        engine.memory()
    );
}

#[test]
fn an_engine_moves_between_threads() {
    fn moves<T: Send>() {}
    moves::<E>();
}

/// A program's output, as pieces any read may cut it into: text, line ends, colours, cursor moves,
/// the other screen and held frames.
fn piece() -> impl Strategy<Value = &'static [u8]> {
    prop::sample::select(vec![
        &b"text "[..],
        b"\r\n",
        b"\x1b[31mred\x1b[0m",
        b"\x1b[2;3H",
        b"\x1b[K",
        b"\x1b[?1049h",
        b"\x1b[?1049l",
        b"\x1b[?2026h",
        b"\x1b[?2026l",
        "\u{65e5}\u{672c}".as_bytes(),
    ])
}

proptest! {
    #![proptest_config(ProptestConfig {
        cases: 256,
        failure_persistence: None,
        rng_seed: proptest::test_runner::RngSeed::Fixed(0x7465_726d),
        ..ProptestConfig::default()
    })]

    /// However a program's output is cut into reads, the screen is the same as for one read.
    #[test]
    fn the_screen_does_not_depend_on_how_output_is_cut(
        pieces in prop::collection::vec(piece(), 0..40),
        cuts in prop::collection::vec(any::<prop::sample::Index>(), 0..12),
    ) {
        let stream: Vec<u8> = pieces.concat();
        let mut whole = engine(6, 24);
        whole.feed(&stream, T0);
        whole.let_go_if_due(T0.after(std::time::Duration::from_secs(60)));

        let mut at: Vec<usize> = cuts.iter().map(|cut| cut.index(stream.len() + 1)).collect();
        at.sort_unstable();
        let mut cut = engine(6, 24);
        let mut from = 0;
        for to in at.into_iter().chain([stream.len()]) {
            cut.feed(stream.get(from..to).unwrap_or_default(), T0);
            from = to.max(from);
        }
        cut.let_go_if_due(T0.after(std::time::Duration::from_secs(60)));

        prop_assert_eq!(whole.text(), cut.text());
        prop_assert_eq!(whole.cursor(), cut.cursor());
        prop_assert_eq!(whole.alternate(), cut.alternate());
    }
}
