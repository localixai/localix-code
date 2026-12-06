//! W3C codes both ways: every key this crate names reads back from its own code, the kinds with
//! numbers hold to their ranges, and a code nobody named is unidentified.

use super::KeyCode;
use super::NAMED;

#[test]
fn every_named_key_reads_back_from_its_code() {
    for (name, key) in NAMED {
        assert_eq!(KeyCode::from_w3c(name), *key, "{name}");
        assert_eq!(key.w3c().as_deref(), Some(*name));
    }
}

#[test]
fn keys_with_numbers_read_back_in_their_ranges() {
    let keys = (b'a'..=b'z')
        .map(KeyCode::Letter)
        .chain((0..=9).map(KeyCode::Digit))
        .chain((0..=9).map(KeyCode::Numpad))
        .chain((1..=25).map(KeyCode::F));
    for key in keys {
        let code = key.w3c();
        assert!(code.is_some(), "{key:?}");
        assert_eq!(code.map(|code| KeyCode::from_w3c(&code)), Some(key));
    }
    assert_eq!(KeyCode::from_w3c("KeyQ"), KeyCode::Letter(b'q'));
    assert_eq!(KeyCode::from_w3c("Digit7"), KeyCode::Digit(7));
    assert_eq!(KeyCode::from_w3c("F12"), KeyCode::F(12));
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
    assert_eq!(KeyCode::Unidentified.w3c(), None);
    assert_eq!(KeyCode::Letter(b'A').w3c(), None);
    assert_eq!(KeyCode::F(0).w3c(), None);
}
