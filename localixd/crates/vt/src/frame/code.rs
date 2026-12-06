//! A key by its W3C `code` (UI Events, `KeyboardEvent.code`): the name a web page, a phone and the
//! desktop's key map give a key's place on the keyboard. Clients of the daemon send a key by it,
//! so a key is read here, once, to the [`KeyCode`] the engine encodes; a name this crate does not
//! know is [`KeyCode::Unidentified`], and the key's text is still typed.

use super::input::KeyCode;

/// The named keys and their W3C codes, one row each, both ways.
const NAMED: &[(&str, KeyCode)] = &[
    ("Backquote", KeyCode::Backquote),
    ("Backslash", KeyCode::Backslash),
    ("BracketLeft", KeyCode::BracketLeft),
    ("BracketRight", KeyCode::BracketRight),
    ("Comma", KeyCode::Comma),
    ("Equal", KeyCode::Equal),
    ("Minus", KeyCode::Minus),
    ("Period", KeyCode::Period),
    ("Quote", KeyCode::Quote),
    ("Semicolon", KeyCode::Semicolon),
    ("Slash", KeyCode::Slash),
    ("IntlBackslash", KeyCode::IntlBackslash),
    ("Backspace", KeyCode::Backspace),
    ("Tab", KeyCode::Tab),
    ("Enter", KeyCode::Enter),
    ("Space", KeyCode::Space),
    ("Escape", KeyCode::Escape),
    ("Delete", KeyCode::Delete),
    ("Insert", KeyCode::Insert),
    ("Home", KeyCode::Home),
    ("End", KeyCode::End),
    ("PageUp", KeyCode::PageUp),
    ("PageDown", KeyCode::PageDown),
    ("ArrowUp", KeyCode::ArrowUp),
    ("ArrowDown", KeyCode::ArrowDown),
    ("ArrowLeft", KeyCode::ArrowLeft),
    ("ArrowRight", KeyCode::ArrowRight),
    ("NumpadAdd", KeyCode::NumpadAdd),
    ("NumpadSubtract", KeyCode::NumpadSubtract),
    ("NumpadMultiply", KeyCode::NumpadMultiply),
    ("NumpadDivide", KeyCode::NumpadDivide),
    ("NumpadDecimal", KeyCode::NumpadDecimal),
    ("NumpadEnter", KeyCode::NumpadEnter),
    ("NumpadEqual", KeyCode::NumpadEqual),
    ("CapsLock", KeyCode::CapsLock),
    ("ShiftLeft", KeyCode::ShiftLeft),
    ("ShiftRight", KeyCode::ShiftRight),
    ("ControlLeft", KeyCode::ControlLeft),
    ("ControlRight", KeyCode::ControlRight),
    ("AltLeft", KeyCode::AltLeft),
    ("AltRight", KeyCode::AltRight),
    ("MetaLeft", KeyCode::MetaLeft),
    ("MetaRight", KeyCode::MetaRight),
    ("ContextMenu", KeyCode::ContextMenu),
];

impl KeyCode {
    /// The key whose W3C `code` is `code`: `KeyA` to `KeyZ`, `Digit0` to `Digit9`, `F1` to
    /// `F25`, `Numpad0` to `Numpad9` and the named keys; anything else is
    /// [`Unidentified`](KeyCode::Unidentified).
    #[must_use]
    pub fn from_w3c(code: &str) -> Self {
        let one = |rest: &str, low: u8, high: u8| match rest.as_bytes() {
            [byte] if (low..=high).contains(byte) => Some(*byte),
            _ => None,
        };
        if let Some(letter) = code
            .strip_prefix("Key")
            .and_then(|rest| one(rest, b'A', b'Z'))
        {
            return Self::Letter(letter.to_ascii_lowercase());
        }
        if let Some(digit) = code
            .strip_prefix("Digit")
            .and_then(|rest| one(rest, b'0', b'9'))
        {
            return Self::Digit(digit - b'0');
        }
        if let Some(digit) = code
            .strip_prefix("Numpad")
            .and_then(|rest| one(rest, b'0', b'9'))
        {
            return Self::Numpad(digit - b'0');
        }
        if let Some(number) = code
            .strip_prefix('F')
            .and_then(|rest| rest.parse::<u8>().ok())
            && (1..=25).contains(&number)
            && !code.starts_with("F0")
        {
            return Self::F(number);
        }
        (NAMED.iter())
            .find(|(name, _)| *name == code)
            .map_or(Self::Unidentified, |(_, key)| *key)
    }

    /// The key's W3C `code`, the name [`from_w3c`](KeyCode::from_w3c) reads back; none for
    /// [`Unidentified`](KeyCode::Unidentified) and for a number out of its kind's range.
    #[must_use]
    pub fn w3c(self) -> Option<String> {
        if let Some((name, _)) = NAMED.iter().find(|(_, key)| *key == self) {
            return Some((*name).to_owned());
        }
        let (kind, number, range) = match self {
            Self::Letter(letter) => {
                return letter
                    .is_ascii_lowercase()
                    .then(|| format!("Key{}", char::from(letter.to_ascii_uppercase())));
            }
            Self::Digit(digit) => ("Digit", digit, 0..=9),
            Self::Numpad(digit) => ("Numpad", digit, 0..=9),
            Self::F(number) => ("F", number, 1..=25),
            Self::Unidentified
            | Self::Backquote
            | Self::Backslash
            | Self::BracketLeft
            | Self::BracketRight
            | Self::Comma
            | Self::Equal
            | Self::Minus
            | Self::Period
            | Self::Quote
            | Self::Semicolon
            | Self::Slash
            | Self::IntlBackslash
            | Self::Backspace
            | Self::Tab
            | Self::Enter
            | Self::Space
            | Self::Escape
            | Self::Delete
            | Self::Insert
            | Self::Home
            | Self::End
            | Self::PageUp
            | Self::PageDown
            | Self::ArrowUp
            | Self::ArrowDown
            | Self::ArrowLeft
            | Self::ArrowRight
            | Self::NumpadAdd
            | Self::NumpadSubtract
            | Self::NumpadMultiply
            | Self::NumpadDivide
            | Self::NumpadDecimal
            | Self::NumpadEnter
            | Self::NumpadEqual
            | Self::CapsLock
            | Self::ShiftLeft
            | Self::ShiftRight
            | Self::ControlLeft
            | Self::ControlRight
            | Self::AltLeft
            | Self::AltRight
            | Self::MetaLeft
            | Self::MetaRight
            | Self::ContextMenu => return None,
        };
        range.contains(&number).then(|| format!("{kind}{number}"))
    }
}

#[cfg(test)]
#[path = "code_tests.rs"]
mod tests;
