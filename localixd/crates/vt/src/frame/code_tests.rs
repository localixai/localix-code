//! W3C codes: every key this crate names is read from its own code, the kinds with numbers hold
//! to their ranges, and a code nobody named is unidentified.

use super::KeyCode;
use super::NAMED;

#[test]
fn every_named_key_is_read_from_its_code() {
    for (name, key) in NAMED {
        assert_eq!(KeyCode::from_w3c(name), *key, "{name}");
    }
}

#[test]
fn keys_with_numbers_are_read_in_their_ranges() {
    for letter in b'a'..=b'z' {
        let code = format!("Key{}", char::from(letter.to_ascii_uppercase()));
        assert_eq!(KeyCode::from_w3c(&code), KeyCode::Letter(letter));
    }
    for digit in 0..=9 {
        let main = KeyCode::from_w3c(&format!("Digit{digit}"));
        assert_eq!(main, KeyCode::Digit(digit));
        let pad = KeyCode::from_w3c(&format!("Numpad{digit}"));
        assert_eq!(pad, KeyCode::Numpad(digit));
    }
    for number in 1..=25 {
        let code = format!("F{number}");
        assert_eq!(KeyCode::from_w3c(&code), KeyCode::F(number));
    }
}

#[test]
fn codes_nobody_named_are_unidentified() {
    for code in [
        "",
        "Key",
        "Keya",
        "KeyAB",
        "Digit10",
        "F0",
        "F01",
        "F26",
        "f1",
        "Numpad",
        "enter",
        "Fn",
        "MediaPlayPause",
    ] {
        assert_eq!(KeyCode::from_w3c(code), KeyCode::Unidentified, "{code:?}");
    }
}
