//! A daemon terminal's screen as this client keeps it: each `_ai.localix/terminals/frame` taken
//! in (a full one replaces every row, another the rows it names), and the view's
//! `surface::Frame` made from what is kept, each row dirty that a frame brought since the view
//! last drew. The daemon owns the screen; this only translates its words into the view's: a
//! span into cells, a look into a style (a palette entry the program named stays one, so a bold
//! one is drawn bright and in the window's theme), the cursor, the scrollbar, the selection and
//! a find's matches as the daemon says them for this connection.

use super::wire::{self, Integer, TerminalLine, TerminalStyle, TerminalsFrameNotification};
use crate::surface::{
    Cell, Color, Colors, Cursor, Flags, Frame, Palette, Rgb, Row, RowId, Scrollbar, Shape, Span,
    Style, Underline, Wide,
};

/// What the view is owed, each more than the one before: nothing, the rows and state a frame
/// changed, or every row drawn anew (a full frame, new colours, the theme).
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Owed {
    #[default]
    Nothing,
    Changed,
    Redraw,
}

/// What is kept of the screen between frames.
#[derive(Debug, Default)]
pub(in crate::terminal) struct Screen {
    columns: u16,
    rows: Vec<Row>,
    /// The rows a frame brought since the view last drew.
    dirty: Vec<bool>,
    /// What the view is owed since it last drew.
    owed: Owed,
    cursor: Cursor,
    scroll: Scrollbar,
    alternate: bool,
    mouse_taken: bool,
    matches: Vec<Span>,
    current: Option<Span>,
    /// The terminal's colours as the daemon says them.
    said: Colors,
    /// The window's theme, over the daemon's colours once given.
    theme: Option<Palette>,
    ended: Option<String>,
}

impl Screen {
    /// Takes in one frame of the daemon's.
    pub(in crate::terminal) fn take(&mut self, frame: &TerminalsFrameNotification) {
        let lines = wire::small(&frame.rows).unwrap_or(0);
        self.columns = wire::small(&frame.cols).unwrap_or(0);
        if frame.full || self.rows.len() != usize::from(lines) {
            self.rows = (0..lines).map(|y| blank(y, self.columns)).collect();
            self.dirty = vec![true; usize::from(lines)];
            self.owe(Owed::Redraw);
        }
        for line in &frame.lines {
            let row = row_of(line, &frame.styles, self.columns);
            let y = usize::from(row.y);
            if let (Some(kept), Some(dirty)) = (self.rows.get_mut(y), self.dirty.get_mut(y)) {
                *kept = row;
                *dirty = true;
            }
        }
        self.cursor = (frame.cursor.as_ref()).map_or_else(Cursor::default, |cursor| Cursor {
            at: wire::small(&cursor.x).zip(wire::small(&cursor.y)),
            shape: shape(&cursor.shape),
            blinking: cursor.blinking,
            wide_tail: cursor.wide_tail.unwrap_or(false),
        });
        self.scroll = Scrollbar {
            total: frame.scroll.total.as_u64().unwrap_or(0),
            offset: frame.scroll.offset.as_u64().unwrap_or(0),
            len: frame.scroll.len.as_u64().unwrap_or(0),
        };
        self.alternate = frame.alternate;
        self.mouse_taken = frame.mouse_taken.unwrap_or(false);
        let mark = |mark: &wire::TerminalMark| Span {
            y: wire::small(&mark.y).unwrap_or(0),
            from: wire::small(&mark.from).unwrap_or(0),
            to: wire::small(&mark.to).unwrap_or(0),
        };
        self.matches = (frame.matches.iter().flatten()).map(mark).collect();
        self.current = frame.current.as_ref().map(mark);
        if let Some(colors) = &frame.colors {
            let said = colors_of(colors, &self.said);
            // New colours repaint every row; the same ones said again do not.
            if said != self.said {
                self.said = said;
                self.owe(Owed::Redraw);
            }
        }
        if let Some(ended) = &frame.ended {
            self.end(wire::status_of(ended.code.as_ref(), ended.signal.as_ref()));
        }
        self.owe(Owed::Changed);
    }

    fn owe(&mut self, at_least: Owed) {
        self.owed = self.owed.max(at_least);
    }

    /// The program ended, with `status` (its exit code, 128 and the signal) when it is known.
    pub(in crate::terminal) fn end(&mut self, status: Option<i32>) {
        let words = crate::terminal::session::ended_words(status);
        if self.ended.as_ref() != Some(&words) {
            self.owe(Owed::Changed);
        }
        self.ended = Some(words);
    }

    /// The window's theme: the text, ground and cursor, and the sixteen colours programs name.
    pub(in crate::terminal) fn theme(&mut self, palette: &Palette) {
        self.theme = Some(*palette);
        self.owe(Owed::Redraw);
    }

    /// The view let go of what it drew: the next frame is every row.
    pub(in crate::terminal) fn redraw(&mut self) {
        self.owe(Owed::Redraw);
    }

    /// Fills `into` with what changed since the last call, every row when `full`; `false` when
    /// nothing did.
    pub(in crate::terminal) fn fill(&mut self, into: &mut Frame, full: bool) -> bool {
        let all = full || self.owed == Owed::Redraw;
        if !all && self.owed == Owed::Nothing {
            return false;
        }
        into.columns = self.columns;
        into.lines = u16::try_from(self.rows.len()).unwrap_or(u16::MAX);
        into.full = all;
        into.rows.clone_from(&self.rows);
        for (row, dirty) in into.rows.iter_mut().zip(&self.dirty) {
            row.dirty = all || *dirty;
        }
        into.cursor = self.cursor;
        into.colors = self.colors();
        into.scroll = self.scroll;
        into.alternate = self.alternate;
        into.mouse_taken = self.mouse_taken;
        into.matches.clone_from(&self.matches);
        into.current = self.current;
        into.ended.clone_from(&self.ended);
        self.dirty.iter_mut().for_each(|dirty| *dirty = false);
        self.owed = Owed::Nothing;
        true
    }

    /// The colours the frame is drawn in: the daemon's, under the window's theme once given.
    fn colors(&self) -> Colors {
        let mut colors = self.said.clone();
        if let Some(theme) = &self.theme {
            colors.foreground = theme.foreground;
            colors.background = theme.background;
            colors.cursor = Some(theme.cursor);
            colors.palette[..16].copy_from_slice(&theme.ansi);
        }
        colors
    }

    /// The screen as text, a line a row, each character in its column.
    pub(in crate::terminal) fn text(&self) -> String {
        let line = |row: &Row| {
            let cells = row.cells.iter().filter(|cell| cell.wide != Wide::Tail);
            let text: String = cells
                .map(|cell| match row.text_of(cell) {
                    "" => " ",
                    text => text,
                })
                .collect();
            text.trim_end().to_owned()
        };
        self.rows.iter().map(line).collect::<Vec<_>>().join("\n")
    }

    /// Where the cursor is, column and row from 0, while it shows on the screen.
    pub(in crate::terminal) fn cursor(&self) -> Option<(u16, u16)> {
        self.cursor.at
    }

    /// Its columns and rows.
    pub(in crate::terminal) fn grid(&self) -> (u16, u16) {
        let lines = u16::try_from(self.rows.len()).unwrap_or(u16::MAX);
        (self.columns, lines)
    }

    /// Whether the program reads the mouse.
    pub(in crate::terminal) fn mouse_taken(&self) -> bool {
        self.mouse_taken
    }

    pub(in crate::terminal) fn ended(&self) -> bool {
        self.ended.is_some()
    }

    /// The row shown at `y`.
    pub(in crate::terminal) fn row(&self, y: u16) -> Option<&Row> {
        self.rows.get(usize::from(y))
    }
}

/// An empty row at `y`, `columns` wide.
fn blank(y: u16, columns: u16) -> Row {
    Row {
        id: RowId(u128::from(y)),
        y,
        dirty: true,
        cells: vec![Cell::default(); usize::from(columns)],
        ..Row::default()
    }
}

/// One row as the wire says it: each span's characters in the cells from its column, a wide one
/// in two, a cluster in one; a cell no span covers is blank.
fn row_of(line: &TerminalLine, styles: &[TerminalStyle], columns: u16) -> Row {
    let y = wire::small(&line.y).unwrap_or(0);
    let mut row = blank(y, columns);
    row.id = RowId(line.id.as_u64().map_or_else(|| u128::from(y), u128::from));
    row.wrapped = line.wrapped.unwrap_or(false);
    row.selected =
        (line.selected.as_ref()).and_then(|s| Some((wire::small(&s.from)?, wire::small(&s.to)?)));
    for span in &line.spans {
        let style = (span.style.as_ref())
            .and_then(|at| styles.get(usize::try_from(at.as_u64()?).ok()?))
            .map_or_else(Style::default, style_of);
        let mut x = usize::from(wire::small(&span.x).unwrap_or(u16::MAX));
        let whole = span.wide.unwrap_or(false) || span.cluster.unwrap_or(false);
        let mut put = |text: &str, wide: Wide, row: &mut Row| {
            let from = u32::try_from(row.text.len()).unwrap_or(u32::MAX);
            row.text.push_str(text);
            let len = u16::try_from(text.len()).unwrap_or(0);
            if let Some(cell) = row.cells.get_mut(x) {
                *cell = Cell {
                    from,
                    len,
                    wide,
                    style,
                };
            }
            x += 1;
        };
        if whole {
            let wide = if span.wide.unwrap_or(false) {
                Wide::Wide
            } else {
                Wide::Narrow
            };
            put(&span.text, wide, &mut row);
            if wide == Wide::Wide {
                put("", Wide::Tail, &mut row);
            }
            continue;
        }
        let mut buffer = [0; 4];
        for c in span.text.chars() {
            put(c.encode_utf8(&mut buffer), Wide::Narrow, &mut row);
        }
    }
    row
}

/// A look as the view's style.
fn style_of(look: &TerminalStyle) -> Style {
    let bit = |on: Option<bool>, flag: u8| if on.unwrap_or(false) { flag } else { 0 };
    let flags = bit(look.bold, Flags::BOLD)
        | bit(look.italic, Flags::ITALIC)
        | bit(look.faint, Flags::FAINT)
        | bit(look.blink, Flags::BLINK)
        | bit(look.inverse, Flags::INVERSE)
        | bit(look.invisible, Flags::INVISIBLE)
        | bit(look.strike, Flags::STRIKE)
        | bit(look.overline, Flags::OVERLINE);
    let underline = match look.underline.as_deref() {
        None => Underline::None,
        Some("double") => Underline::Double,
        Some("curly") => Underline::Curly,
        Some("dotted") => Underline::Dotted,
        Some("dashed") => Underline::Dashed,
        // `single`, and a kind this client does not know, as the contract says.
        Some(_) => Underline::Single,
    };
    Style {
        fg: color(look.fg_index.as_ref(), look.fg.as_deref()),
        bg: color(look.bg_index.as_ref(), look.bg.as_deref()),
        flags: Flags(flags),
        underline,
        underline_color: color(
            look.underline_color_index.as_ref(),
            look.underline_color.as_deref(),
        ),
    }
}

/// A colour the program named by its palette entry, else by its value, else the terminal's own.
fn color(index: Option<&Integer>, hex: Option<&str>) -> Color {
    let entry = index
        .and_then(Integer::as_u64)
        .and_then(|at| u8::try_from(at).ok());
    match (entry, hex.and_then(rgb)) {
        (Some(at), _) => Color::Palette(at),
        (None, Some(rgb)) => Color::Rgb(rgb),
        (None, None) => Color::Default,
    }
}

/// `#rrggbb` read; none for anything else.
pub(super) fn rgb(hex: &str) -> Option<Rgb> {
    let digits = hex.strip_prefix('#').filter(|d| d.len() == 6)?;
    u32::from_str_radix(digits, 16).ok().map(Rgb::hex)
}

fn shape(shape: &str) -> Shape {
    match shape {
        "bar" => Shape::Bar,
        "underline" => Shape::Underline,
        "hollow" => Shape::Hollow,
        // `block`, and a shape this client does not know, as the contract says.
        _ => Shape::Block,
    }
}

/// The terminal's colours as the daemon says them, over those it said before.
fn colors_of(said: &wire::TerminalColors, before: &Colors) -> Colors {
    let mut colors = before.clone();
    colors.foreground = rgb(&said.foreground).unwrap_or(before.foreground);
    colors.background = rgb(&said.background).unwrap_or(before.background);
    colors.cursor = said.cursor.as_deref().and_then(rgb);
    for (entry, hex) in colors.palette.iter_mut().zip(said.palette.iter().flatten()) {
        *entry = rgb(hex).unwrap_or(*entry);
    }
    colors
}

#[cfg(test)]
#[path = "screen_tests.rs"]
mod tests;
