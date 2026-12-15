//! Unit tests of the log's text fields: bounds in bytes, no trimming, no control character, the
//! known platforms.

use super::{LogField, LogText, PLATFORMS};

#[test]
fn a_field_is_taken_exactly_as_written_within_its_bytes() {
    assert_eq!(LogText::new(LogField::Name, "mac").unwrap().as_str(), "mac");
    assert!(
        LogText::new(LogField::Name, &"é".repeat(32)).is_some(),
        "64 bytes"
    );
    assert!(
        LogText::new(LogField::Name, &"é".repeat(33)).is_none(),
        "66 bytes"
    );
    assert!(LogText::new(LogField::Label, &"x".repeat(64)).is_some());
    assert!(LogText::new(LogField::Label, &"x".repeat(65)).is_none());
    for bad in ["", " mac", "mac ", "ma\nc", "\u{7f}"] {
        assert!(LogText::new(LogField::Name, bad).is_none(), "{bad:?}");
    }
}

#[test]
fn a_platform_is_one_of_the_six() {
    for p in PLATFORMS {
        assert!(LogText::new(LogField::Platform, p).is_some(), "{p}");
    }
    for bad in ["freebsd", "MacOS", "", "linux "] {
        assert!(LogText::new(LogField::Platform, bad).is_none(), "{bad:?}");
    }
}
