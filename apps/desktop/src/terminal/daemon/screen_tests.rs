//! The daemon's frames kept, and the view's frame made from them.

use serde_json::{Value, json};

use super::Screen;
use crate::surface::{Color, Frame, Palette, Rgb, RowId, Shape, Wide};

fn frame(full: bool, lines: Value, styles: Value) -> super::TerminalsFrameNotification {
    let mut frame = json!({
        "terminalId": "t", "cols": 6, "rows": 2, "full": full,
        "cursor": {"x": 2, "y": 1, "shape": "bar", "blinking": true},
        "alternate": false, "scroll": {"total": 40, "offset": 38, "len": 2},
        "colors": {"foreground": "#d8d8d8", "background": "#101010"}
    });
    (frame["lines"], frame["styles"]) = (lines, styles);
    serde_json::from_value(frame).unwrap()
}

/// Each row's characters in their columns, a blank cell as a space.
fn texts(drawn: &Frame) -> Vec<String> {
    let line = |row: &crate::surface::Row| {
        let cells = row.cells.iter().filter(|cell| cell.wide != Wide::Tail);
        let text: String = cells
            .map(|cell| match row.text_of(cell) {
                "" => " ",
                text => text,
            })
            .collect();
        text.trim_end().to_owned()
    };
    drawn.rows.iter().map(line).collect()
}

#[test]
fn a_full_frame_is_every_row_in_cells_with_its_id_cursor_and_colours() {
    let mut screen = Screen::default();
    let lines = json!([
        {"id": 7, "y": 0, "wrapped": true, "spans": [{"x": 0, "text": "ab"}, {"x": 3, "text": "日", "wide": true}]},
        {"id": 8, "y": 1, "spans": [{"x": 1, "text": "e\u{301}", "cluster": true}, {"x": 2, "text": "x", "style": 0}]}
    ]);
    screen.take(&frame(
        true,
        lines,
        json!([{"fgIndex": 1, "fg": "#ff0000", "bold": true}]),
    ));
    let mut drawn = Frame::default();
    assert!(screen.fill(&mut drawn, false));
    assert!(drawn.full);
    assert_eq!((drawn.columns, drawn.lines), (6, 2));
    assert_eq!(texts(&drawn), ["ab 日", " e\u{301}x"]);
    let first = &drawn.rows[0];
    assert_eq!(
        (first.id, first.wrapped, first.dirty),
        (RowId(7), true, true)
    );
    assert_eq!(
        (first.cells[3].wide, first.cells[4].wide),
        (Wide::Wide, Wide::Tail)
    );
    let styled = drawn.rows[1].cells[2].style;
    // A palette entry stays one: the view draws a bold one bright, in its theme.
    assert_eq!(styled.fg, Color::Palette(1));
    assert!(styled.flags.has(crate::surface::Flags::BOLD));
    assert_eq!(drawn.cursor.at, Some((2, 1)));
    assert_eq!(
        (drawn.cursor.shape, drawn.cursor.blinking),
        (Shape::Bar, true)
    );
    assert_eq!(drawn.colors.background, Rgb::hex(0x10_10_10));
    assert_eq!((drawn.scroll.total, drawn.scroll.offset), (40, 38));
}

#[test]
fn a_partial_frame_draws_anew_only_the_rows_it_brought_and_then_nothing() {
    let mut screen = Screen::default();
    let both = json!([{"id": 1, "y": 0, "spans": []}, {"id": 2, "y": 1, "spans": []}]);
    screen.take(&frame(true, both, json!([])));
    let mut drawn = Frame::default();
    screen.fill(&mut drawn, false);
    screen.take(&frame(
        false,
        json!([{"id": 3, "y": 1, "spans": [{"x": 0, "text": "$"}]}]),
        json!([]),
    ));
    assert!(screen.fill(&mut drawn, false));
    assert!(!drawn.full);
    assert_eq!(
        drawn
            .rows
            .iter()
            .map(|row| (row.id, row.dirty))
            .collect::<Vec<_>>(),
        [(RowId(1), false), (RowId(3), true)]
    );
    assert!(!screen.fill(&mut drawn, false), "nothing new");
    assert!(
        screen.fill(&mut drawn, true),
        "the view asked for all of it"
    );
    assert!(drawn.rows.iter().all(|row| row.dirty));
}

#[test]
fn the_windows_theme_is_drawn_over_the_daemons_colours() {
    let mut screen = Screen::default();
    screen.take(&frame(true, json!([]), json!([])));
    let theme = Palette {
        foreground: Rgb::hex(0x11_11_11),
        background: Rgb::hex(0x22_22_22),
        cursor: Rgb::hex(0x33_33_33),
        ansi: [Rgb::hex(0x44_44_44); 16],
    };
    screen.theme(&theme);
    let mut drawn = Frame::default();
    assert!(screen.fill(&mut drawn, false));
    assert!(drawn.full, "every row is drawn in the new colours");
    assert_eq!(drawn.colors.foreground, theme.foreground);
    assert_eq!(drawn.colors.palette[15], Rgb::hex(0x44_44_44));
}

#[test]
fn an_end_is_said_under_what_the_program_left() {
    let mut screen = Screen::default();
    screen.take(&frame(true, json!([]), json!([])));
    let mut drawn = Frame::default();
    screen.fill(&mut drawn, false);
    screen.end(Some(&super::Integer::from(3_u32)));
    assert!(screen.fill(&mut drawn, false));
    assert_eq!(drawn.ended.as_deref(), Some("(the program exited with 3)"));
}

#[test]
fn the_screen_reads_as_its_lines() {
    let mut screen = Screen::default();
    let lines = json!([{"id": 1, "y": 0, "spans": [{"x": 0, "text": "$ ls"}]}, {"id": 2, "y": 1, "spans": [{"x": 2, "text": "a"}]}]);
    screen.take(&frame(true, lines, json!([])));
    assert_eq!(screen.text(), "$ ls\n  a");
}
