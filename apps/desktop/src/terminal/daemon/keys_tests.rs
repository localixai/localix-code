//! The person's keys as the daemon's terminal is told them.

use serde_json::{Value, json};

use super::{code, input, named};
use crate::surface::{Key, KeyAction, KeyCode, Mods, OptionMeta};

fn sent(key: &Key, meta: OptionMeta) -> Option<Value> {
    input(key, meta).map(|event| serde_json::to_value(event).unwrap())
}

fn key(code: KeyCode, mods: u16, text: &str) -> Key {
    Key {
        code,
        mods: Mods(mods),
        text: text.into(),
        ..Key::default()
    }
}

#[test]
fn control_c_is_its_place_its_character_and_control() {
    // The layout gives the control code; the contract wants the character.
    let mut ctrl_c = key(KeyCode::Letter(b'c'), Mods::CTRL, "\x03");
    ctrl_c.unshifted = Some('c');
    assert_eq!(
        sent(&ctrl_c, OptionMeta::Off),
        Some(json!({"type": "key", "code": "KeyC", "text": "c", "mods": {"ctrl": true}}))
    );
}

#[test]
fn a_named_key_types_nothing_and_holds_no_modifier() {
    assert_eq!(
        sent(&key(KeyCode::Enter, 0, ""), OptionMeta::Off),
        Some(json!({"type": "key", "code": "Enter"}))
    );
    assert_eq!(
        sent(&key(KeyCode::ArrowUp, Mods::SHIFT, ""), OptionMeta::Off),
        Some(json!({"type": "key", "code": "ArrowUp", "mods": {"shift": true}}))
    );
}

#[test]
fn a_release_a_modifier_alone_and_a_composing_key_send_nothing() {
    let mut released = key(KeyCode::Letter(b'a'), 0, "a");
    released.action = KeyAction::Release;
    assert_eq!(sent(&released, OptionMeta::Off), None);
    assert_eq!(
        sent(&key(KeyCode::ShiftLeft, Mods::SHIFT, ""), OptionMeta::Off),
        None
    );
    let mut composing = key(KeyCode::Letter(b'a'), 0, "a");
    composing.composing = true;
    assert_eq!(sent(&composing, OptionMeta::Off), None);
}

#[test]
fn a_macs_own_keys_go_as_the_readline_keys_the_apps_sessions_send() {
    // ⌘← to the line's start, ⌥⌫ a word back.
    assert_eq!(
        sent(&key(KeyCode::ArrowLeft, Mods::SUPER, ""), OptionMeta::Off),
        Some(json!({"type": "text", "text": "\u{1}"}))
    );
    assert_eq!(
        sent(&key(KeyCode::Backspace, Mods::ALT, ""), OptionMeta::Off),
        Some(json!({"type": "text", "text": "\u{17}"}))
    );
}

#[test]
fn option_as_meta_is_said_only_for_the_option_that_is_meta() {
    let alt_x = key(KeyCode::Letter(b'x'), Mods::ALT, "≈");
    let meta = sent(&alt_x, OptionMeta::Left).unwrap();
    assert_eq!(meta["optionMeta"], true);
    let right = key(KeyCode::Letter(b'x'), Mods::ALT | Mods::ALT_RIGHT, "≈");
    assert_eq!(
        sent(&right, OptionMeta::Left).unwrap().get("optionMeta"),
        None
    );
    assert_eq!(sent(&alt_x, OptionMeta::Off).unwrap()["text"], "≈");
}

#[test]
fn each_place_has_its_w3c_name() {
    assert_eq!(code(KeyCode::Letter(b'q')).as_deref(), Some("KeyQ"));
    assert_eq!(code(KeyCode::Digit(7)).as_deref(), Some("Digit7"));
    assert_eq!(code(KeyCode::F(12)).as_deref(), Some("F12"));
    assert_eq!(code(KeyCode::Numpad(0)).as_deref(), Some("Numpad0"));
    assert_eq!(code(KeyCode::MetaLeft), None);
}

/// What a call naming `name` sends.
fn called(name: &str) -> Option<Value> {
    named(name).map(|event| serde_json::to_value(event).unwrap())
}

#[test]
fn a_key_a_call_names_is_its_place_and_one_character_is_typed() {
    assert_eq!(
        called("Enter"),
        Some(json!({"type": "key", "code": "Enter"}))
    );
    assert_eq!(
        called("arrow-up"),
        Some(json!({"type": "key", "code": "ArrowUp"}))
    );
    assert_eq!(called("F12"), Some(json!({"type": "key", "code": "F12"})));
    assert_eq!(
        called("Shift-Tab"),
        Some(json!({"type": "key", "code": "Tab", "mods": {"shift": true}}))
    );
    assert_eq!(called("q"), Some(json!({"type": "text", "text": "q"})));
    assert_eq!(called("F13"), None);
    assert_eq!(called("Hyper"), None);
}

#[test]
fn control_with_a_letter_is_that_letter_held_with_control() {
    let ctrl_c = Some(json!({"type": "key", "code": "KeyC", "text": "c", "mods": {"ctrl": true}}));
    for name in ["Ctrl-C", "ctrl+c", "ctrlc", "Ctrl C"] {
        assert_eq!(called(name), ctrl_c, "{name}");
    }
    assert_eq!(
        called("Ctrl-["),
        Some(json!({"type": "text", "text": "\u{1b}"}))
    );
    assert_eq!(called("Ctrl-1"), None);
}
