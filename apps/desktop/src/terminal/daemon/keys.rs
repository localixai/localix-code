//! A key the person pressed, as the daemon's terminal is told it: by its place (the W3C
//! `KeyboardEvent.code`), what it types, the modifiers held and whether the Option held is Meta;
//! the daemon encodes it as the program asked. A Mac terminal's own keys (⌘← to the line's start,
//! ⌥⌫ a word back) are sent as the readline keys every shell and REPL reads (`mac.rs`). A key an
//! agent names in a call (`Enter`, `Ctrl-C`, `F5`) is told the same way (`named`).

use super::wire::{self, TerminalInput, TerminalMods};
use crate::surface::{Key, KeyAction, KeyCode, Mods, OptionMeta};

/// What `key` sends, with `meta` the Option key that is Meta; none for a key that sends nothing
/// (a release, a modifier alone, one an input method is composing with).
pub(in crate::terminal) fn input(key: &Key, meta: OptionMeta) -> Option<TerminalInput> {
    if key.action == KeyAction::Release || key.composing {
        return None;
    }
    let is_meta = meta.is_meta(key.mods);
    if let Some(sent) = super::mac::sent(key, is_meta) {
        return std::str::from_utf8(sent).ok().map(wire::typed);
    }
    let Some(code) = code(key.code) else {
        // A key with no place the contract names: what it types, if anything.
        return (!key.text.is_empty()).then(|| wire::typed(&key.text));
    };
    let text = typed(key);
    let mods = mods(key.mods);
    let option_meta = is_meta && key.mods.has(Mods::ALT);
    Some(wire::pressed(&code, text, mods, option_meta))
}

/// What the key types, as the contract has it: the character, never the control code a layout
/// gives a key with Control held (its character unshifted then); none for a key that types
/// nothing.
fn typed(key: &Key) -> Option<String> {
    let text = match key.text.chars().any(char::is_control) {
        true => key.unshifted.map(String::from)?,
        false => key.text.clone(),
    };
    let fits = !text.is_empty() && text.chars().count() <= 32;
    fits.then_some(text)
}

/// The modifiers held, as the contract names them; none when none is.
pub(super) fn mods(mods: Mods) -> Option<TerminalMods> {
    let held = |mod_: u16| mods.has(mod_).then_some(true);
    let wire = TerminalMods {
        shift: held(Mods::SHIFT),
        ctrl: held(Mods::CTRL),
        alt: held(Mods::ALT),
        meta: held(Mods::SUPER),
        extra: std::collections::BTreeMap::new(),
    };
    let any = [wire.shift, wire.ctrl, wire.alt, wire.meta]
        .iter()
        .any(Option::is_some);
    any.then_some(wire)
}

/// The W3C `code` of a key; none for a modifier alone and a key with no known place.
pub(super) fn code(code: KeyCode) -> Option<String> {
    let named = match code {
        KeyCode::Letter(letter) => {
            return Some(format!("Key{}", letter.to_ascii_uppercase() as char));
        }
        KeyCode::Digit(n) => return Some(format!("Digit{n}")),
        KeyCode::F(n) => return Some(format!("F{n}")),
        KeyCode::Numpad(n) => return Some(format!("Numpad{n}")),
        KeyCode::Unidentified
        | KeyCode::CapsLock
        | KeyCode::ShiftLeft
        | KeyCode::ShiftRight
        | KeyCode::ControlLeft
        | KeyCode::ControlRight
        | KeyCode::AltLeft
        | KeyCode::AltRight
        | KeyCode::MetaLeft
        | KeyCode::MetaRight => return None,
        KeyCode::Backquote => "Backquote",
        KeyCode::Backslash => "Backslash",
        KeyCode::BracketLeft => "BracketLeft",
        KeyCode::BracketRight => "BracketRight",
        KeyCode::Comma => "Comma",
        KeyCode::Equal => "Equal",
        KeyCode::Minus => "Minus",
        KeyCode::Period => "Period",
        KeyCode::Quote => "Quote",
        KeyCode::Semicolon => "Semicolon",
        KeyCode::Slash => "Slash",
        KeyCode::IntlBackslash => "IntlBackslash",
        KeyCode::Backspace => "Backspace",
        KeyCode::Tab => "Tab",
        KeyCode::Enter => "Enter",
        KeyCode::Space => "Space",
        KeyCode::Escape => "Escape",
        KeyCode::Delete => "Delete",
        KeyCode::Insert => "Insert",
        KeyCode::Home => "Home",
        KeyCode::End => "End",
        KeyCode::PageUp => "PageUp",
        KeyCode::PageDown => "PageDown",
        KeyCode::ArrowUp => "ArrowUp",
        KeyCode::ArrowDown => "ArrowDown",
        KeyCode::ArrowLeft => "ArrowLeft",
        KeyCode::ArrowRight => "ArrowRight",
        KeyCode::NumpadAdd => "NumpadAdd",
        KeyCode::NumpadSubtract => "NumpadSubtract",
        KeyCode::NumpadMultiply => "NumpadMultiply",
        KeyCode::NumpadDivide => "NumpadDivide",
        KeyCode::NumpadDecimal => "NumpadDecimal",
        KeyCode::NumpadEnter => "NumpadEnter",
        KeyCode::NumpadEqual => "NumpadEqual",
        KeyCode::ContextMenu => "ContextMenu",
    };
    Some(named.to_owned())
}

/// The keys a call may name, as a call that names another is told.
pub(in crate::terminal) const NAMES: &str = "Enter, Tab, Escape, Backspace, Space, Up, Down, \
Left, Right, Home, End, PageUp, PageDown, Delete, F1-F12, Ctrl-<letter>, or one character";

/// The key a call names, as the daemon is told it: one character is typed; a name is the key of
/// that place, Control with a letter that letter's key held with Control, and Control with one
/// of `@[\]^_` the byte it sends. None for a name no key has.
pub(in crate::terminal) fn named(name: &str) -> Option<TerminalInput> {
    let mut chars = name.chars();
    if let (Some(only), None) = (chars.next(), chars.next())
        && !only.is_control()
    {
        return Some(wire::typed(name));
    }
    let lower = name.trim().to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix("ctrl") {
        return control(rest);
    }
    let plain: String = (lower.chars())
        .filter(|c| !matches!(c, ' ' | '_' | '-' | '+'))
        .collect();
    let plain = plain.strip_prefix("arrow").unwrap_or(&plain);
    let at = |code: &str| Some(wire::pressed(code, None, None, false));
    match plain {
        "enter" | "return" => at("Enter"),
        "tab" => at("Tab"),
        "shifttab" | "backtab" => Some(wire::pressed("Tab", None, mods(Mods(Mods::SHIFT)), false)),
        "escape" | "esc" => at("Escape"),
        "backspace" => at("Backspace"),
        "space" => Some(wire::pressed("Space", Some(" ".into()), None, false)),
        "delete" | "del" => at("Delete"),
        "insert" | "ins" => at("Insert"),
        "pageup" | "pgup" => at("PageUp"),
        "pagedown" | "pgdn" | "pgdown" => at("PageDown"),
        "up" => at("ArrowUp"),
        "down" => at("ArrowDown"),
        "right" => at("ArrowRight"),
        "left" => at("ArrowLeft"),
        "home" => at("Home"),
        "end" => at("End"),
        function => {
            let n: u8 = function.strip_prefix('f')?.parse().ok()?;
            (1..=12)
                .contains(&n)
                .then(|| wire::pressed(&format!("F{n}"), None, None, false))
        }
    }
}

/// Control with the key `rest` names (`-c`, `+c`, `c`).
fn control(rest: &str) -> Option<TerminalInput> {
    let separated = rest.strip_prefix(['-', '+', ' ', '_']).unwrap_or(rest);
    let key = [separated, rest].into_iter().find(|key| key.len() == 1)?;
    let key = key.as_bytes()[0];
    if key.is_ascii_lowercase() {
        let code = format!("Key{}", key.to_ascii_uppercase() as char);
        let text = Some(char::from(key).to_string());
        return Some(wire::pressed(&code, text, mods(Mods(Mods::CTRL)), false));
    }
    let byte = char::from(key.to_ascii_uppercase() & 0x1f);
    b"@[\\]^_"
        .contains(&key)
        .then(|| wire::typed(&byte.to_string()))
}

#[cfg(test)]
#[path = "keys_tests.rs"]
mod tests;
