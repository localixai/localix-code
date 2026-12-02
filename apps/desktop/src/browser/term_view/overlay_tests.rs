//! What lies over the rows: the cursor as a block with its character in the ground's colour, an
//! outline in a pane not in use, none when hidden; the scrollbar only with history, its slider
//! never shorter than 20 points; once the program ended, no cursor and a dim line that says how,
//! where the cursor was; the cursor blinks only as asked, in use, and without less motion.

use super::{OFFER, blinks, cursor, note, offer_at, offered, scrollbar};
use crate::browser::term_view::theme::Theme;
use crate::surface::{Cell, Frame, Row, Scrollbar, Shape, Style, Wide};

/// A row of `cells` (each its text and style).
fn row_of(y: u16, cells: &[(&str, Style)]) -> Row {
    let mut row = Row {
        y,
        dirty: true,
        ..Row::default()
    };
    for (text, style) in cells {
        let wide = match text.chars().next().map(|c| c as u32) {
            Some(0x3000..=0x9fff) => Wide::Wide,
            _ => Wide::Narrow,
        };
        let from = u32::try_from(row.text.len()).unwrap();
        row.text.push_str(text);
        let len = u16::try_from(text.len()).unwrap();
        row.cells.push(Cell {
            from,
            len,
            wide,
            style: *style,
        });
        if wide == Wide::Wide {
            row.cells.push(Cell {
                wide: Wide::Tail,
                ..Cell::default()
            });
        }
    }
    row
}

fn plain(text: &str) -> Vec<(&str, Style)> {
    text.split("")
        .filter(|c| !c.is_empty())
        .map(|c| (c, Style::default()))
        .collect()
}

fn frame_of(rows: Vec<Row>) -> Frame {
    let mut frame = Frame {
        rows,
        ..Frame::default()
    };
    let theme = Theme::new(true).palette();
    frame.colors.foreground = theme.foreground;
    frame.colors.background = theme.background;
    for (at, colour) in theme.ansi.iter().enumerate() {
        frame.colors.palette[at] = *colour;
    }
    frame
}

#[test]
fn the_cursor_is_a_block_with_its_character_in_the_grounds_colour_and_an_outline_when_idle() {
    let mut frame = frame_of(vec![row_of(0, &plain("ab"))]);
    frame.cursor.at = Some((1, 0));
    let mut theme = Theme::new(true);
    let drawn = cursor(&frame, theme).unwrap();
    assert_eq!(
        (drawn.column, drawn.y, drawn.width, drawn.shape),
        (1, 0, 1, Shape::Block)
    );
    assert_eq!(drawn.paint.rgb, theme.fg());
    let under = drawn.under.unwrap();
    assert_eq!((under.text.as_str(), under.paint.rgb), ("b", theme.bg()));
    theme.active = false;
    assert_eq!(cursor(&frame, theme).unwrap().shape, Shape::Hollow);
    frame.cursor.at = None;
    assert!(cursor(&frame, theme).is_none());
}

#[test]
fn the_scrollbar_shows_only_with_history() {
    let mut frame = frame_of(vec![]);
    frame.scroll = Scrollbar {
        total: 40,
        offset: 0,
        len: 40,
    };
    assert_eq!(scrollbar(&frame, 400.0), None);
    frame.scroll = Scrollbar {
        total: 400,
        offset: 360,
        len: 40,
    };
    assert_eq!(
        scrollbar(&frame, 400.0),
        Some((360.0, 40.0)),
        "at the bottom"
    );
    frame.scroll = Scrollbar {
        total: 100_000,
        offset: 0,
        len: 40,
    };
    assert_eq!(
        scrollbar(&frame, 400.0),
        Some((0.0, 20.0)),
        "never shorter than 20"
    );
}

#[test]
fn a_program_that_ended_has_a_dim_line_where_its_cursor_was_and_no_cursor() {
    let theme = Theme::new(true);
    let mut frame = Frame {
        columns: 40,
        lines: 3,
        rows: vec![row_of(0, &plain("$ make"))],
        ..Frame::default()
    };
    frame.cursor.at = Some((0, 1));
    assert!(note(&frame, theme).is_none(), "nothing while it runs");
    frame.ended = Some("(the program exited with 2)".into());
    assert!(
        cursor(&frame, theme).is_none(),
        "the line takes the cursor's place"
    );
    let (y, paint) = note(&frame, theme).unwrap();
    assert_eq!(y, 1, "at the start of the cursor's row");
    let run = &paint.runs[0];
    assert_eq!(run.text, "(the program exited with 2)");
    assert_eq!(run.columns[1], (1, 1));
    assert!(run.paint.alpha < 255, "dim, as faint text is");
    frame.cursor.at = Some((6, 1));
    assert_eq!(
        note(&frame, theme).unwrap().0,
        2,
        "under a line the cursor is in"
    );
    frame.cursor.at = Some((6, 2));
    assert!(note(&frame, theme).is_none(), "no row under the last");
}

#[test]
fn the_cursor_blinks_only_as_its_program_asked_in_use_and_with_motion() {
    let mut frame = Frame::default();
    frame.cursor.at = Some((0, 0));
    assert!(!blinks(&frame, true, false), "steady unless asked");
    frame.cursor.blinking = true;
    assert!(blinks(&frame, true, false));
    assert!(
        !blinks(&frame, false, false),
        "not out of use or out of sight"
    );
    assert!(!blinks(&frame, true, true), "not with less motion");
    frame.ended = Some("(the program ended)".into());
    assert!(!blinks(&frame, true, false), "not once the program ended");
}

/// A frame 40 columns by 5 lines, the cursor at `at`, offering `words`.
fn offering(at: (u16, u16), words: &str) -> Frame {
    let mut frame = frame_of(vec![]);
    (frame.columns, frame.lines) = (40, 5);
    frame.cursor.at = Some(at);
    frame.offer = Some(words.into());
    frame
}

#[test]
fn an_offer_lies_at_the_right_of_the_prompt_dim_and_a_click_on_it_is_taken() {
    let theme = Theme::new(true);
    let frame = offering((10, 2), "Continue Claude Code");
    // Its last letter a column short of the edge.
    let span = offered(&frame).unwrap();
    assert_eq!((span.y, span.from, span.to), (2, 19, 38));
    let (y, paint) = note(&frame, theme).unwrap();
    assert_eq!(y, 2);
    let [run] = paint.runs.as_slice() else {
        panic!("one run: {paint:?}")
    };
    assert_eq!(run.text, "Continue Claude Code");
    assert_eq!(run.columns.first(), Some(&(0, 19)));
    assert_eq!(run.end, 39);
    assert_eq!(
        offer_at(&frame, 25, 2).map(|link| link.uri),
        Some(OFFER.into())
    );
    assert_eq!(
        offer_at(&frame, 18, 2),
        None,
        "what the person typed is theirs"
    );
    assert_eq!(offer_at(&frame, 25, 3), None);
    // Pointed at, it is lit: brighter than at rest.
    let mut lit = frame;
    lit.link = vec![span];
    assert_ne!(note(&lit, theme).unwrap().1.runs[0].paint, run.paint);
}

#[test]
fn an_offer_with_no_room_beside_the_prompt_goes_under_it_and_none_where_it_cannot_be_seen() {
    let theme = Theme::new(true);
    let typed = offering((30, 2), "Continue Claude Code");
    let span = offered(&typed).unwrap();
    assert_eq!((span.y, span.from, span.to), (3, 19, 38), "the row under");
    assert_eq!(
        offered(&offering((30, 4), "Continue Claude Code")),
        None,
        "no row under the last"
    );
    let mut narrow = offering((0, 0), "Continue Claude Code");
    narrow.columns = 12;
    assert_eq!(offered(&narrow), None, "too narrow");
    let mut full_screen = offering((0, 0), "Continue Claude Code");
    full_screen.alternate = true;
    assert_eq!(offered(&full_screen), None, "a full-screen program's");
    let mut hidden = offering((0, 0), "Continue Claude Code");
    hidden.cursor.at = None;
    assert_eq!(offered(&hidden), None, "the prompt is out of view");
    let mut ended = offering((0, 0), "Continue Claude Code");
    ended.ended = Some("(the program ended)".into());
    assert_eq!(offered(&ended), None);
    assert_eq!(
        note(&ended, theme).unwrap().1.runs[0].text,
        "(the program ended)"
    );
}
