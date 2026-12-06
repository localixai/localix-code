//! What a client types into a terminal (`_ai.localix/terminals/input`): key events, text and
//! pastes, never bytes. The daemon keeps the terminal's screen and knows what its program asked
//! (application keys, bracketed paste, a richer key protocol), so it encodes each event as that
//! program reads it, the same for every client. A closed union (P3): an event of a type this
//! build does not know is refused with `-32602`, the reason naming the field (ACP: forward
//! compatibility does not make request parameters permissive).

use serde::{Deserialize, Serialize};

use crate::ids::TerminalId;
use crate::wire::{Meta, chars_within, present, text};

/// The most events one `_ai.localix/terminals/input` carries.
pub const TERMINAL_EVENTS: usize = 256;
/// The most characters of one text or paste event.
pub const TERMINAL_TEXT: usize = 65_536;

text!(
    /// What a text or paste event carries: up to [`TERMINAL_TEXT`] characters.
    TerminalText,
    "a text of at most 65536 characters",
    |text| chars_within(text, 0, TERMINAL_TEXT).then_some(text)
);

text!(
    /// A key by its place on the keyboard, as the W3C `KeyboardEvent.code` names it (`KeyA`,
    /// `Enter`, `ArrowUp`): 1 to 32 characters.
    KeyCode,
    "a key code of 1 to 32 characters",
    |text| chars_within(text, 1, 32).then_some(text)
);

text!(
    /// What a key types with the person's layout and the modifiers held: up to 32 characters.
    KeyText,
    "a key's text of at most 32 characters",
    |text| chars_within(text, 0, 32).then_some(text)
);

/// The modifiers held with a key; one absent is not held.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "one flag per modifier key, each held or not on its own; the schema's own shape"
)]
pub struct TerminalMods {
    /// Shift.
    #[serde(default)]
    pub shift: bool,
    /// Control.
    #[serde(default)]
    pub ctrl: bool,
    /// Alt (Option on a Mac).
    #[serde(default)]
    pub alt: bool,
    /// Meta (Command on a Mac, the Windows key elsewhere).
    #[serde(default)]
    pub meta: bool,
}

/// One thing typed into a terminal, tagged by `type`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalInput {
    /// Text typed (a dictation, an input method's composition): sent as the program reads typing.
    Text {
        /// The text.
        text: TerminalText,
    },
    /// Text pasted: bracketed when the program asked for bracketed paste.
    Paste {
        /// The text.
        text: TerminalText,
    },
    /// A key pressed.
    Key {
        /// The key, by its place.
        code: KeyCode,
        /// What it types with the layout and the modifiers held; absent for a key that types
        /// nothing.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        text: Option<KeyText>,
        /// The modifiers held; absent: none.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        mods: Option<TerminalMods>,
    },
}

/// A request's events, closed and bounded: 1 to [`TERMINAL_EVENTS`], and an event of a type this
/// build does not know refused with the field named.
fn events<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<TerminalInput>, D::Error> {
    let events = Vec::<TerminalInput>::deserialize(deserializer)
        .map_err(|error| serde::de::Error::custom(format_args!("events: {error}")))?;
    if (1..=TERMINAL_EVENTS).contains(&events.len()) {
        Ok(events)
    } else {
        Err(serde::de::Error::custom("events: 1 to 256 events"))
    }
}

/// `_ai.localix/terminals/input`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsInputParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// What was typed, in order.
    #[serde(deserialize_with = "events")]
    pub events: Vec<TerminalInput>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(TerminalMods, TerminalsInputParams);
