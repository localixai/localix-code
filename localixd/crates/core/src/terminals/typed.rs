//! What a person did, as `_ai.localix/terminals/input` says it, made into the bytes the program
//! reads, as the program asked (its keyboard modes, its cursor keys, bracketed paste): the engine
//! encodes them, so a client sends the key it saw and never a program's escape sequences.

use localixd_contracts::ext::terminal_input::{KeyText, TerminalInput, TerminalMods};
use localixd_vt::{Engine, Ghostty, Key, KeyAction, KeyCode, Mods, OptionMeta};

/// The bytes `events` type into the program of `screen`, in order.
pub(super) fn bytes(screen: &mut Ghostty, events: &[TerminalInput]) -> Vec<u8> {
    let mut out = Vec::new();
    for event in events {
        match event {
            TerminalInput::Text { text } => out.extend_from_slice(text.as_str().as_bytes()),
            TerminalInput::Paste { text } => out.extend(screen.paste_bytes(text.as_str())),
            TerminalInput::Key { code, text, mods } => {
                let key = key(code.as_str(), text.as_ref().map(KeyText::as_str), *mods);
                out.extend(screen.encode_key(&key, OptionMeta::Off));
            }
        }
    }
    out
}

/// A key pressed: the key by its W3C `code`, the text it makes with the layout and the modifiers
/// held (shift taken by the layout when it made text), and the character it makes alone.
fn key(code: &str, text: Option<&str>, mods: Option<TerminalMods>) -> Key {
    let code = KeyCode::from_w3c(code);
    let mods = mods.unwrap_or_default();
    let held = [
        (mods.shift, Mods::SHIFT),
        (mods.ctrl, Mods::CTRL),
        (mods.alt, Mods::ALT),
        (mods.meta, Mods::SUPER),
    ]
    .into_iter()
    .filter(|(on, _)| *on)
    .fold(0, |bits, (_, bit)| bits | bit);
    let text = text.unwrap_or_default().to_owned();
    let consumed = if mods.shift && !text.is_empty() {
        Mods::SHIFT
    } else {
        0
    };
    let unshifted = if let KeyCode::Letter(letter) = code {
        Some(char::from(letter))
    } else if let KeyCode::Digit(digit) = code {
        char::from_digit(u32::from(digit), 10)
    } else {
        (code == KeyCode::Space).then_some(' ')
    };
    Key {
        code,
        action: KeyAction::Press,
        mods: Mods(held),
        consumed: Mods(consumed),
        text,
        unshifted,
        composing: false,
    }
}
