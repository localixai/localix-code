//! What a client keeps of a terminal, as `tests/lossless.rs` reads it: a frame drawn cell by cell
//! (text, width, look), and a wire frame decoded over what the client kept, as a client of the
//! contract decodes one, palette entries by number.

use localixd_contracts::ext::terminal_frame::{
    TerminalColor, TerminalCursorShape, TerminalFrame, TerminalMark, TerminalStyle,
};
use localixd_contracts::ext::terminal_style::TerminalUnderline;
use localixd_contracts::wire::{Open, Whole};
use localixd_vt::{Color, Flags, Rgb, Shape, Style, Underline, Wide};

/// One cell as a view draws it: its text (blank as empty), how wide it is, its look.
pub(super) type Cell = (String, Wide, Style);

/// One row as a view draws it, and its id (the engine's or the wire's).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Line<Id> {
    pub(super) id: Id,
    pub(super) wrapped: bool,
    pub(super) selected: Option<(u16, u16)>,
    pub(super) cells: Vec<Cell>,
}

/// A frame as a view draws it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Drawn<Id> {
    pub(super) size: (u16, u16),
    pub(super) lines: Vec<Line<Id>>,
    pub(super) cursor: Option<((u16, u16), Shape, bool, bool)>,
    pub(super) colors: (Rgb, Rgb, Option<Rgb>, Vec<Rgb>),
    pub(super) scroll: (u64, u64, u64),
    pub(super) alternate: bool,
    pub(super) mouse: bool,
    pub(super) matches: Vec<(u16, u16, u16)>,
    pub(super) current: Option<(u16, u16, u16)>,
}

/// A cell as drawn: a blank and the empty column of a wide character that went on, both blank;
/// the second column of a wide one has no look of its own.
pub(super) fn cell(text: &str, wide: Wide, style: Style) -> Cell {
    let text = if text == " " { "" } else { text };
    match wide {
        Wide::Narrow | Wide::Head => (text.to_owned(), Wide::Narrow, style),
        Wide::Wide => (text.to_owned(), Wide::Wide, style),
        Wide::Tail => (String::new(), Wide::Tail, Style::default()),
    }
}

fn rgb(hex: &str) -> Rgb {
    Rgb::hex(u32::from_str_radix(hex.trim_start_matches('#'), 16).unwrap())
}

fn color(hex: Option<&str>, index: Option<u64>) -> Color {
    match (index, hex) {
        (Some(at), _) => Color::Palette(u8::try_from(at).unwrap()),
        (None, Some(hex)) => Color::Rgb(rgb(hex)),
        (None, None) => Color::Default,
    }
}

/// A look as the wire said it.
fn style(look: &TerminalStyle) -> Style {
    let bits = [
        (look.bold, Flags::BOLD),
        (look.italic, Flags::ITALIC),
        (look.faint, Flags::FAINT),
        (look.blink, Flags::BLINK),
        (look.inverse, Flags::INVERSE),
        (look.invisible, Flags::INVISIBLE),
        (look.strike, Flags::STRIKE),
        (look.overline, Flags::OVERLINE),
    ];
    let flags = (bits.iter()).fold(
        0,
        |all, (on, bit)| if on.is_some() { all | bit } else { all },
    );
    let underline = match look.underline {
        None => Underline::None,
        Some(Open::Known(TerminalUnderline::Double)) => Underline::Double,
        Some(Open::Known(TerminalUnderline::Curly)) => Underline::Curly,
        Some(Open::Known(TerminalUnderline::Dotted)) => Underline::Dotted,
        Some(Open::Known(TerminalUnderline::Dashed)) => Underline::Dashed,
        Some(_) => Underline::Single,
    };
    Style {
        fg: color(
            look.fg.as_ref().map(TerminalColor::as_str),
            look.fg_index.map(Whole::get),
        ),
        bg: look.bg.as_ref().map(|c| rgb(c.as_str())),
        bg_index: look
            .bg_index
            .map(|at| u8::try_from(Whole::get(at)).unwrap()),
        flags: Flags(flags),
        underline,
        underline_color: color(
            look.underline_color.as_ref().map(TerminalColor::as_str),
            look.underline_color_index.map(Whole::get),
        ),
    }
}

fn at(n: impl Into<u64>) -> u16 {
    u16::try_from(n.into()).unwrap()
}

fn wire_mark(m: &TerminalMark) -> (u16, u16, u16) {
    (at(m.y.get()), at(m.from.get()), at(m.to.get()))
}

/// What a client keeps of a terminal: `frame` drawn over `kept` (whole when it is full).
pub(super) fn decoded(frame: &TerminalFrame, kept: Option<Drawn<u64>>) -> Drawn<u64> {
    let (cols, rows) = (at(frame.cols.get()), at(frame.rows.get()));
    let blank = || (String::new(), Wide::Narrow, Style::default());
    let mut was = if frame.full { empty() } else { kept.unwrap() };
    was.lines.resize_with(usize::from(rows), || Line {
        id: 0,
        wrapped: false,
        selected: None,
        cells: Vec::new(),
    });
    for line in &frame.lines {
        let mut cells: Vec<Cell> = vec![blank(); usize::from(cols)];
        for span in &line.spans {
            let x = usize::from(at(span.x.get()));
            let look = span.style.map_or_else(Style::default, |i| {
                style(&frame.styles[usize::try_from(i.get()).unwrap()])
            });
            let text = if span.text == " " {
                ""
            } else {
                span.text.as_str()
            };
            if span.wide.is_some() {
                cells[x] = (text.to_owned(), Wide::Wide, look);
                cells[x + 1] = (String::new(), Wide::Tail, Style::default());
            } else if span.cluster.is_some() {
                cells[x] = (text.to_owned(), Wide::Narrow, look);
            } else {
                for (i, ch) in span.text.chars().enumerate() {
                    cells[x + i] = cell(&ch.to_string(), Wide::Narrow, look);
                }
            }
        }
        was.lines[usize::from(at(line.y.get()))] = Line {
            id: line.id.get(),
            wrapped: line.wrapped.is_some(),
            selected: line.selected.map(|s| (at(s.from.get()), at(s.to.get()))),
            cells,
        };
    }
    was.size = (cols, rows);
    was.cursor = frame.cursor.as_ref().map(|c| {
        let shape = match c.shape {
            Open::Known(TerminalCursorShape::Bar) => Shape::Bar,
            Open::Known(TerminalCursorShape::Underline) => Shape::Underline,
            Open::Known(TerminalCursorShape::Hollow) => Shape::Hollow,
            Open::Known(TerminalCursorShape::Block) | Open::Unknown(_) => Shape::Block,
        };
        let place = (at(c.x.get()), at(c.y.get()));
        (place, shape, c.blinking, c.wide_tail.is_some())
    });
    if let Some(colors) = &frame.colors {
        let palette = colors.palette.as_ref().unwrap();
        was.colors = (
            rgb(colors.foreground.as_str()),
            rgb(colors.background.as_str()),
            colors.cursor.as_ref().map(|c| rgb(c.as_str())),
            palette.iter().map(|c| rgb(c.as_str())).collect(),
        );
    }
    let s = frame.scroll;
    was.scroll = (s.total.get(), s.offset.get(), s.len.get());
    was.alternate = frame.alternate;
    was.mouse = frame.mouse_taken.is_some();
    was.matches = (frame.matches.iter().flatten()).map(wire_mark).collect();
    was.current = frame.current.as_ref().map(wire_mark);
    was
}

pub(super) fn empty() -> Drawn<u64> {
    Drawn {
        size: (0, 0),
        lines: Vec::new(),
        cursor: None,
        colors: (Rgb::default(), Rgb::default(), None, Vec::new()),
        scroll: (0, 0, 0),
        alternate: false,
        mouse: false,
        matches: Vec::new(),
        current: None,
    }
}
