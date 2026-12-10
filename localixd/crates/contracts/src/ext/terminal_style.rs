//! How a terminal's cells look on the wire (`_ai.localix/terminals/frame`): a colour as
//! `#rrggbb`, a span's look with only what differs from the terminal's default, and the palette
//! entry a colour came from, so a client that draws bold text bright knows which one it was. What a
//! client receives, so the enums are open (`Open`, D3).

use serde::{Deserialize, Serialize};

use crate::wire::{Open, True, Variant, Whole, present, text};

/// An entry of the terminal's 256-colour palette.
pub type PaletteIndex = Whole<0, 255>;

pub(crate) fn hex_color(text: &str) -> Option<&str> {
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
    /// The palette entry `fg` is, when the program named one (SGR 30-37, 90-97, 38;5): a client
    /// may draw a bold one of the first eight as its bright twin.
    #[serde(
        rename = "fgIndex",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub fg_index: Option<PaletteIndex>,
    /// The palette entry `bg` is, when the program named one (SGR 40-47, 100-107, 48;5): a
    /// client may draw it in its own theme.
    #[serde(
        rename = "bgIndex",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub bg_index: Option<PaletteIndex>,
    /// The palette entry `underlineColor` is, when the program named one (SGR 58;5).
    #[serde(
        rename = "underlineColorIndex",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub underline_color_index: Option<PaletteIndex>,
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

crate::wire::objects!(TerminalStyle);
