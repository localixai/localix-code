//! What a client is shown of a terminal (`_ai.localix/terminals/frame`): the screen the daemon
//! keeps, as rows of styled text. A full frame holds every row; the next ones only the rows that
//! changed since that connection's previous frame, so a client draws them over what it has. What a
//! client receives, so the enums are open (`Open`, D3) and a value a newer daemon adds is read.

use serde::{Deserialize, Serialize};

use crate::ext::terminals::Cells;
use crate::ids::TerminalId;
use crate::wire::{Count, Open, True, Variant, Whole, present, text};

/// The most rows one frame carries.
pub const FRAME_LINES: usize = 1000;
/// The most spans one row carries.
pub const LINE_SPANS: usize = 2000;
/// The most styles one frame carries.
pub const FRAME_STYLES: usize = 65_536;

/// A column or a row of the screen, from 0 at the left or the top.
pub type CellAt = Whole<0, 999>;
/// A style's place in its frame's `styles`.
pub type StyleIndex = Whole<0, 65_535>;

fn hex_color(text: &str) -> Option<&str> {
    let digits = text.strip_prefix('#')?;
    let lower_hex = |byte: u8| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte);
    (digits.len() == 6 && digits.bytes().all(lower_hex)).then_some(text)
}

text!(
    /// A colour as `#rrggbb`, lowercase hex.
    TerminalColor,
    "a colour #rrggbb",
    hex_color
);

/// How text is underlined.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalUnderline {
    /// One straight line.
    Single,
    /// Two straight lines.
    Double,
    /// A wavy line.
    Curly,
    /// A dotted line.
    Dotted,
    /// A dashed line.
    Dashed,
}

impl Variant for TerminalUnderline {}

/// How the cursor is drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalCursorShape {
    /// A filled cell.
    Block,
    /// A thin bar before the cell.
    Bar,
    /// A line under the cell.
    Underline,
    /// An outlined cell (a terminal the person is not typing into).
    Hollow,
}

impl Variant for TerminalCursorShape {}

/// How a span looks; a field absent is the terminal's default for it.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalStyle {
    /// The text's colour; absent: the terminal's foreground.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub fg: Option<TerminalColor>,
    /// The cells' colour; absent: the terminal's background.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub bg: Option<TerminalColor>,
    /// The underline's colour; absent: the text's.
    #[serde(
        rename = "underlineColor",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub underline_color: Option<TerminalColor>,
    /// Bold.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub bold: Option<True>,
    /// Italic.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub italic: Option<True>,
    /// Faint.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub faint: Option<True>,
    /// Blinking.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub blink: Option<True>,
    /// The foreground and background swapped.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub inverse: Option<True>,
    /// Not drawn (the cells keep their place).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub invisible: Option<True>,
    /// Struck through.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub strike: Option<True>,
    /// A line over the text.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub overline: Option<True>,
    /// How it is underlined; absent: not. A kind a client does not know is drawn as `single`.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub underline: Option<Open<TerminalUnderline>>,
}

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
}

/// One row of the screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalLine {
    /// The row, from 0 at the top of what is shown.
    pub y: CellAt,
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

crate::wire::objects!(
    TerminalStyle,
    TerminalSpan,
    TerminalLine,
    TerminalCursor,
    TerminalScroll,
    TerminalColors,
    TerminalFrame,
);
