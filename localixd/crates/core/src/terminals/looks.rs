//! How the engine's looks are said on the wire (`_ai.localix/terminals/frame`): a frame's table of
//! styles (each look once, the default look none), a colour as `#rrggbb` with the palette entry it
//! came from, the cursor, and the terminal's own colours with its whole palette. The engine knows
//! nothing of the wire; this is the one place its looks become the contract's.

use std::collections::HashMap;

use localixd_contracts::ext::terminal_frame::{
    CellAt, FRAME_STYLES, PaletteIndex, StyleIndex, TerminalColor, TerminalColors, TerminalCursor,
    TerminalCursorShape, TerminalStyle, TerminalUnderline,
};
use localixd_contracts::wire::True;
use localixd_vt::{Color, Colors, Cursor, Flags, Rgb, Shape, Style, Underline};

/// The cursor where it is in view.
pub(super) fn cursor(cursor: &Cursor) -> Option<TerminalCursor> {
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
        wide_tail: cursor.wide_tail.then_some(True),
    })
}

/// The terminal's own colours and its whole palette; none when one does not read as a colour.
pub(super) fn colors(colors: &Colors) -> Option<TerminalColors> {
    let palette = (colors.palette.iter().copied())
        .map(hex)
        .collect::<Option<Vec<_>>>()?;
    Some(TerminalColors {
        foreground: hex(colors.foreground)?,
        background: hex(colors.background)?,
        cursor: colors.cursor.and_then(hex),
        palette: Some(palette),
    })
}

/// A message's table of styles, each look once; the palette its colours are read from.
pub(super) struct Styles<'a> {
    colors: &'a Colors,
    pub(super) table: Vec<TerminalStyle>,
    seen: HashMap<Style, Option<StyleIndex>>,
}

impl<'a> Styles<'a> {
    pub(super) fn new(colors: &'a Colors) -> Self {
        Self {
            colors,
            table: Vec::new(),
            seen: HashMap::new(),
        }
    }

    /// The index of `style`'s look in the table, added the first time; none for the default
    /// look, or once the table is full (the look is then drawn as the default).
    pub(super) fn index(&mut self, style: &Style) -> Option<StyleIndex> {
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
            fg_index: index(style.fg),
            bg_index: style.bg_index.map(Color::Palette).and_then(index),
            underline_color_index: index(style.underline_color),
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

/// The palette entry a colour is, when it is one.
fn index(color: Color) -> Option<PaletteIndex> {
    match color {
        Color::Palette(at) => PaletteIndex::new(u64::from(at)).ok(),
        Color::Default | Color::Rgb(_) => None,
    }
}

/// `rgb` as `#rrggbb` (six lowercase hex digits after `#`, which always read as a colour).
pub(super) fn hex(rgb: Rgb) -> Option<TerminalColor> {
    TerminalColor::try_from(format!("#{:02x}{:02x}{:02x}", rgb.r, rgb.g, rgb.b)).ok()
}
