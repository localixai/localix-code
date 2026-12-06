//! A terminal's screen as clients are sent it (`_ai.localix/terminals/frame`). The engine draws
//! the screen once for the terminal (`vt::View`: what changed since its last drawing; the engine
//! keeps one set of changed rows, so one drawer per screen), and the rows it drew are kept here,
//! as spans of one look each; every viewer is then sent the rows that changed, and one that
//! starts viewing, or missed a frame, the whole screen from what is kept. A row's blank cells of
//! the default look at its end are left out; the looks of a message become its table of styles,
//! the default look none; colours become `#rrggbb`. The engine knows nothing of the wire.

use std::collections::{BTreeSet, HashMap};

use localixd_contracts::ext::terminal_frame::{
    CellAt, FRAME_STYLES, StyleIndex, TerminalColor, TerminalColors, TerminalCursor,
    TerminalCursorShape, TerminalFrame, TerminalLine, TerminalScroll, TerminalSpan, TerminalStyle,
    TerminalUnderline,
};
use localixd_contracts::ext::terminals::Cells;
use localixd_contracts::ids::TerminalId;
use localixd_contracts::wire::{Count, True};
use localixd_vt::{Color, Colors, Cursor, Flags, Frame, Rgb, Row, Scrollbar, Shape, Style};
use localixd_vt::{Underline, Wide};

/// One span as kept: its first column, its text, its look, whether it is one wide character.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Kept {
    x: u16,
    text: String,
    style: Style,
    wide: bool,
}

/// The colours a viewer was last told: told again only when they change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) struct Told {
    colors: Option<(Rgb, Rgb, Option<Rgb>)>,
}

/// What a drawing changed: the rows, whether anything else a viewer is told did, and whether
/// the screen's size did (every viewer is then sent the whole screen).
#[derive(Debug, Default)]
pub(super) struct Changed {
    pub(super) rows: BTreeSet<u16>,
    pub(super) rest: bool,
    pub(super) size: bool,
}

impl Changed {
    /// Whether there is anything to tell.
    pub(super) fn any(&self) -> bool {
        self.rest || !self.rows.is_empty()
    }
}

/// The screen as last drawn, kept for every viewer.
#[derive(Debug, Default)]
pub(super) struct Screen {
    rows: Vec<Vec<Kept>>,
    columns: u16,
    cursor: Cursor,
    scroll: Scrollbar,
    alternate: bool,
    colors: Colors,
}

impl Screen {
    /// Takes in `frame`, the engine's drawing: the rows it drew replace those kept.
    pub(super) fn update(&mut self, frame: &Frame) -> Changed {
        let mut changed = Changed::default();
        let lines = usize::from(frame.lines);
        if self.rows.len() != lines || self.columns != frame.columns {
            self.rows.resize_with(lines, Vec::new);
            self.columns = frame.columns;
            changed.rest = true;
            changed.size = true;
        }
        for row in frame.rows.iter().filter(|row| frame.full || row.dirty) {
            if let Some(kept) = self.rows.get_mut(usize::from(row.y)) {
                let spans = spans(row);
                if *kept != spans {
                    *kept = spans;
                    changed.rows.insert(row.y);
                }
            }
        }
        let rest = (frame.cursor, frame.scroll, frame.alternate);
        if rest != (self.cursor, self.scroll, self.alternate) || self.colors != frame.colors {
            (self.cursor, self.scroll, self.alternate) = rest;
            self.colors = frame.colors.clone();
            changed.rest = true;
        }
        changed
    }

    /// The message for terminal `id`: the rows `only` names, every row when none; the colours
    /// on a whole screen or when `told` had others. None when a number does not fit the wire.
    pub(super) fn message(
        &self,
        id: &TerminalId,
        only: Option<&BTreeSet<u16>>,
        told: &mut Told,
    ) -> Option<TerminalFrame> {
        let mut styles = Styles::new(&self.colors);
        let lines = (0..=u16::MAX)
            .zip(&self.rows)
            .filter(|(y, _)| only.is_none_or(|only| only.contains(y)))
            .map(|(y, spans)| line(y, spans, &mut styles))
            .collect::<Option<Vec<_>>>()?;
        let full = only.is_none();
        let colors = (
            self.colors.foreground,
            self.colors.background,
            self.colors.cursor,
        );
        let colors = if full || told.colors != Some(colors) {
            told.colors = Some(colors);
            Some(TerminalColors {
                foreground: hex(self.colors.foreground)?,
                background: hex(self.colors.background)?,
                cursor: self.colors.cursor.and_then(hex),
            })
        } else {
            None
        };
        Some(TerminalFrame {
            terminal_id: id.clone(),
            cols: Cells::new(u64::from(self.columns)).ok()?,
            rows: Cells::new(u64::try_from(self.rows.len()).ok()?).ok()?,
            full,
            lines,
            styles: styles.table,
            cursor: cursor(&self.cursor),
            alternate: self.alternate,
            scroll: TerminalScroll {
                total: Count::new(self.scroll.total).ok()?,
                offset: Count::new(self.scroll.offset).ok()?,
                len: Count::new(self.scroll.len).ok()?,
            },
            colors,
        })
    }
}

/// A drawn row as spans: a wide character a span of its own, its second column left out, the
/// blank cells of the default look at the end left out.
fn spans(row: &Row) -> Vec<Kept> {
    let shown = (row.cells.iter())
        .rposition(|cell| {
            !(matches!(row.text_of(cell), "" | " ") && cell.style == Style::default())
        })
        .map_or(0, |last| last.saturating_add(1));
    let mut spans: Vec<Kept> = Vec::new();
    // Whether the last span is still open: a narrow cell of the same look joins it.
    let mut open = false;
    for (x, cell) in (0..=u16::MAX).zip(row.cells.iter().take(shown)) {
        if matches!(cell.wide, Wide::Tail | Wide::Head) {
            open = false;
            continue;
        }
        let wide = cell.wide == Wide::Wide;
        let text = match row.text_of(cell) {
            "" => " ",
            text => text,
        };
        match spans.last_mut() {
            Some(last) if open && !wide && last.style == cell.style => last.text.push_str(text),
            _ => {
                spans.push(Kept {
                    x,
                    text: text.to_owned(),
                    style: cell.style,
                    wide,
                });
                open = !wide;
            }
        }
    }
    spans
}

/// Row `y` as the wire says it.
fn line(y: u16, spans: &[Kept], styles: &mut Styles<'_>) -> Option<TerminalLine> {
    let spans = (spans.iter())
        .map(|span| {
            Some(TerminalSpan {
                x: CellAt::new(u64::from(span.x)).ok()?,
                text: span.text.clone(),
                style: styles.index(&span.style),
                wide: span.wide.then_some(True),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    Some(TerminalLine {
        y: CellAt::new(u64::from(y)).ok()?,
        spans,
    })
}

/// The cursor where it is in view.
fn cursor(cursor: &Cursor) -> Option<TerminalCursor> {
    let (x, y) = cursor.at?;
    let shape = match cursor.shape {
        Shape::Block => TerminalCursorShape::Block,
        Shape::Bar => TerminalCursorShape::Bar,
        Shape::Underline => TerminalCursorShape::Underline,
        Shape::Hollow => TerminalCursorShape::Hollow,
    };
    Some(TerminalCursor {
        x: CellAt::new(u64::from(x)).ok()?,
        y: CellAt::new(u64::from(y)).ok()?,
        shape: shape.into(),
        blinking: cursor.blinking,
    })
}

/// A message's table of styles, each look once; the palette its colours are read from.
struct Styles<'a> {
    colors: &'a Colors,
    table: Vec<TerminalStyle>,
    seen: HashMap<Style, Option<StyleIndex>>,
}

impl<'a> Styles<'a> {
    fn new(colors: &'a Colors) -> Self {
        Self {
            colors,
            table: Vec::new(),
            seen: HashMap::new(),
        }
    }

    /// The index of `style`'s look in the table, added the first time; none for the default
    /// look, or once the table is full (the look is then drawn as the default).
    fn index(&mut self, style: &Style) -> Option<StyleIndex> {
        if *style == Style::default() {
            return None;
        }
        if let Some(index) = self.seen.get(style) {
            return *index;
        }
        let index = (self.table.len() < FRAME_STYLES)
            .then(|| u64::try_from(self.table.len()).ok())
            .flatten()
            .and_then(|at| StyleIndex::new(at).ok());
        if index.is_some() {
            self.table.push(self.wire(style));
        }
        self.seen.insert(*style, index);
        index
    }

    /// `style` as the wire says it.
    fn wire(&self, style: &Style) -> TerminalStyle {
        let flag = |bit: u8| Flags::has(style.flags, bit).then_some(True);
        let underline = match style.underline {
            Underline::None => None,
            Underline::Single => Some(TerminalUnderline::Single),
            Underline::Double => Some(TerminalUnderline::Double),
            Underline::Curly => Some(TerminalUnderline::Curly),
            Underline::Dotted => Some(TerminalUnderline::Dotted),
            Underline::Dashed => Some(TerminalUnderline::Dashed),
        };
        TerminalStyle {
            fg: self.color(style.fg),
            bg: style.bg.and_then(hex),
            underline_color: self.color(style.underline_color),
            bold: flag(Flags::BOLD),
            italic: flag(Flags::ITALIC),
            faint: flag(Flags::FAINT),
            blink: flag(Flags::BLINK),
            inverse: flag(Flags::INVERSE),
            invisible: flag(Flags::INVISIBLE),
            strike: flag(Flags::STRIKE),
            overline: flag(Flags::OVERLINE),
            underline: underline.map(Into::into),
        }
    }

    /// A colour as `#rrggbb`, a palette entry read from the terminal's palette; none for the
    /// terminal's own.
    fn color(&self, color: Color) -> Option<TerminalColor> {
        match color {
            Color::Default => None,
            Color::Palette(at) => (self.colors.palette.get(usize::from(at)).copied()).and_then(hex),
            Color::Rgb(rgb) => hex(rgb),
        }
    }
}

/// `rgb` as `#rrggbb` (six lowercase hex digits after `#`, which always read as a colour).
fn hex(rgb: Rgb) -> Option<TerminalColor> {
    TerminalColor::try_from(format!("#{:02x}{:02x}{:02x}", rgb.r, rgb.g, rgb.b)).ok()
}
