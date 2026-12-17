//! Unit tests of a machine's hello: trimmed, bounded, no control characters.

use super::{BadHello, Hello};
use alloc::string::String;

#[test]
fn a_hello_is_kept_trimmed() {
    let hello = Hello::new("  Desk ", "desk.local", "0.9.0\n", [7; 32]).unwrap();
    assert_eq!(
        (hello.name(), hello.hostname(), hello.version()),
        ("Desk", "desk.local", "0.9.0")
    );
    assert_eq!(hello.noise(), &[7; 32]);
}

#[test]
fn each_field_is_bounded_and_named_when_refused() {
    let long = "é".repeat(256);
    let at_bound = "é".repeat(255);
    assert!(Hello::new(&at_bound, &at_bound, &"v".repeat(64), [0; 32]).is_ok());
    assert_eq!(Hello::new(&long, "h", "v", [0; 32]), Err(BadHello::Name));
    assert_eq!(
        Hello::new("n", &long, "v", [0; 32]),
        Err(BadHello::Hostname)
    );
    assert_eq!(
        Hello::new("n", "h", &"v".repeat(65), [0; 32]),
        Err(BadHello::Version)
    );
}

#[test]
fn an_empty_or_control_character_field_is_refused() {
    assert_eq!(Hello::new("   ", "h", "v", [0; 32]), Err(BadHello::Name));
    assert_eq!(
        Hello::new("a\u{1b}[2J", "h", "v", [0; 32]),
        Err(BadHello::Name)
    );
    assert_eq!(Hello::new("n", "h", "", [0; 32]), Err(BadHello::Version));
    let line = String::from("two\nlines");
    assert_eq!(
        Hello::new("n", &line, "v", [0; 32]),
        Err(BadHello::Hostname)
    );
}

#[test]
fn a_hello_says_its_admission_only_when_it_named_one() {
    let silent = Hello::new("n", "h", "v", [0; 32])
        .unwrap()
        .running(Some(crate::Platform::Linux));
    assert!(!silent.says_admission());
    assert_eq!(silent.admission(), crate::Admission::Log);
    assert_eq!(silent.platform(), Some(crate::Platform::Linux));
    let said = Hello::new("n", "h", "v", [0; 32])
        .unwrap()
        .admitting(crate::Admission::Log, None);
    assert!(said.says_admission());
    assert_eq!(said.admission(), crate::Admission::Log);
}
