//! What a client is shown of a terminal (`_ai.localix/terminals/frame`): the screen the daemon
//! keeps, as rows of styled text. A full frame holds every row; the next ones only the rows that
//! changed since that connection's previous frame, so a client draws them over what it has. What a
//! client receives, so the enums are open (`Open`, D3) and a value a newer daemon adds is read.

use serde::{Deserialize, Serialize};

pub use crate::ext::terminal_style::{
    PaletteIndex, TerminalColor, TerminalCursorShape, TerminalStyle, TerminalUnderline,
};
use crate::ext::terminals::{Cells, TerminalEnd};
use crate::ids::TerminalId;
use crate::wire::{Count, Open, True, Whole, present};

/// The most rows one frame carries.
pub const FRAME_LINES: usize = 1000;
/// The most spans one row carries.
pub const LINE_SPANS: usize = 2000;
/// The most styles one frame carries.
pub const FRAME_STYLES: usize = 65_536;
/// The most matches of a find one frame marks.
pub const FRAME_MATCHES: usize = 65_536;
/// The colours of a terminal's palette, every one sent.
pub const PALETTE: usize = 256;

/// A column or a row of the screen, from 0 at the left or the top.
pub type CellAt = Whole<0, 999>;
/// A style's place in its frame's `styles`.
pub type StyleIndex = Whole<0, 65_535>;

/// A run of cells of one row in one style.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalSpan {
    /// Its first column.
    pub x: CellAt,
    /// Its text.
    pub text: String,
    /// Its style, by its place in the frame's `styles`; absent: the default look.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub style: Option<StyleIndex>,
    /// `true` when it is one character two columns wide.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub wide: Option<True>,
    /// `true` when it is one cell one column wide whose character is made of several code points
    /// (a letter and its marks); a span with neither this nor `wide` is a character a column.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cluster: Option<True>,
}

/// Columns `from` to `to` of a row, both in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalColumns {
    /// The first column.
    pub from: CellAt,
    /// The last column, in.
    pub to: CellAt,
}

/// Columns `from` to `to` (both in) of the row `y` shown: a match of a find, a stretch of a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalMark {
    /// The row, from 0 at the top of what is shown.
    pub y: CellAt,
    /// The first column.
    pub from: CellAt,
    /// The last column, in.
    pub to: CellAt,
}

/// Where a connection's find is: the current match counted from the top from 1 (0 for none),
/// and how many there are.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalFound {
    /// The current match, from 1; 0 for none.
    pub at: Count,
    /// How many matches there are.
    pub total: Count,
}

/// One row of the screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalLine {
    /// The row's id: it stays with the row while it is shown, as the view scrolls and the
    /// program writes, and is never another row's in this terminal; a row that leaves the view
    /// and comes back may have a new one. A client may keep what it drew of a row by it.
    pub id: Count,
    /// The row, from 0 at the top of what is shown.
    pub y: CellAt,
    /// `true` when the line goes on in the next row (it wrapped there).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub wrapped: Option<True>,
    /// The columns of it this connection selected; absent: none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub selected: Option<TerminalColumns>,
    /// Its text, left to right; a cell no span covers is blank.
    #[serde(deserialize_with = "spans")]
    pub spans: Vec<TerminalSpan>,
}

/// The cursor, where it is shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalCursor {
    /// Its column.
    pub x: CellAt,
    /// Its row.
    pub y: CellAt,
    /// How it is drawn; a shape a client does not know is drawn as `block`.
    pub shape: Open<TerminalCursorShape>,
    /// Whether it blinks.
    pub blinking: bool,
    /// `true` when it stands on the second column of a wide character (drawn over both).
    #[serde(
        rename = "wideTail",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub wide_tail: Option<True>,
}

/// Where the rows shown are in the terminal's history.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalScroll {
    /// The rows there are in all, history and screen.
    pub total: Count,
    /// The first row shown, counted from the oldest.
    pub offset: Count,
    /// The rows shown.
    pub len: Count,
}

/// The terminal's own colours.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalColors {
    /// Text with no colour of its own.
    pub foreground: TerminalColor,
    /// Cells with no colour of their own.
    pub background: TerminalColor,
    /// The cursor's; absent: the client's choice.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cursor: Option<TerminalColor>,
    /// The 256 colours programs name by number, as the program last set them: entry `n` is the
    /// colour of index `n`.
    #[serde(
        default,
        deserialize_with = "palette",
        skip_serializing_if = "Option::is_none"
    )]
    pub palette: Option<Vec<TerminalColor>>,
}

/// `_ai.localix/terminals/frame`: what a terminal shows, to each connection attached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalFrame {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Its width.
    pub cols: Cells,
    /// Its height.
    pub rows: Cells,
    /// `true` when `lines` holds every row of the screen; else only the rows that changed since
    /// this connection's previous frame.
    pub full: bool,
    /// The rows.
    #[serde(deserialize_with = "lines")]
    pub lines: Vec<TerminalLine>,
    /// The styles the spans name, by place.
    #[serde(deserialize_with = "styles")]
    pub styles: Vec<TerminalStyle>,
    /// The cursor; absent when it is hidden or out of view.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cursor: Option<TerminalCursor>,
    /// `true` while a full-screen program's own screen is shown.
    pub alternate: bool,
    /// Where the rows shown are in its history.
    pub scroll: TerminalScroll,
    /// Its colours: on a full frame, and when they change.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub colors: Option<TerminalColors>,
    /// `true` while the program takes the mouse: a client sends it pointer events
    /// (`input`'s `mouse`) rather than selecting.
    #[serde(
        rename = "mouseTaken",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub mouse_taken: Option<True>,
    /// This connection's find's matches among the rows shown; absent: none.
    #[serde(
        default,
        deserialize_with = "matches",
        skip_serializing_if = "Option::is_none"
    )]
    pub matches: Option<Vec<TerminalMark>>,
    /// Where this connection's find is, on every frame while it has one: counted again as
    /// output comes, so a client shows the count without asking.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub found: Option<TerminalFound>,
    /// The match this connection's find is at, when it is shown.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub current: Option<TerminalMark>,
    /// How the program ended, on a full frame once it has (a viewer attached before hears
    /// `exited`).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub ended: Option<TerminalEnd>,
}

/// A list of at most `max` items.
fn at_most<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
    max: usize,
    what: &'static str,
) -> Result<Vec<T>, D::Error> {
    let items = Vec::<T>::deserialize(deserializer)?;
    if items.len() <= max {
        Ok(items)
    } else {
        Err(serde::de::Error::custom(format_args!(
            "at most {max} {what}"
        )))
    }
}

fn spans<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<TerminalSpan>, D::Error> {
    at_most(d, LINE_SPANS, "spans")
}

fn lines<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<TerminalLine>, D::Error> {
    at_most(d, FRAME_LINES, "lines")
}

fn styles<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<TerminalStyle>, D::Error> {
    at_most(d, FRAME_STYLES, "styles")
}

fn matches<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Vec<TerminalMark>>, D::Error> {
    at_most(d, FRAME_MATCHES, "matches").map(Some)
}

fn palette<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Vec<TerminalColor>>, D::Error> {
    let colors = Vec::<TerminalColor>::deserialize(d)?;
    if colors.len() == PALETTE {
        Ok(Some(colors))
    } else {
        Err(serde::de::Error::custom("a palette of 256 colours"))
    }
}

crate::wire::objects!(
    TerminalColumns,
    TerminalMark,
    TerminalFound,
    TerminalSpan,
    TerminalLine,
    TerminalCursor,
    TerminalScroll,
    TerminalColors,
    TerminalFrame,
);
