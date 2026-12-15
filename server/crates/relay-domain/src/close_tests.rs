//! What an end of a stream may pass to the other in its close (docs/RELAY.md, "Streams").

use super::Passed;
use alloc::string::String;

#[test]
fn a_normal_close_and_an_applications_codes_pass_as_they_came() {
    for (code, reason) in [
        (1000, ""),
        (4000, "a"),
        (4400, "e2e_failed"),
        (4999, "revoked"),
    ] {
        let passed = Passed::new(code, reason).expect("passes");
        assert_eq!((passed.code(), passed.reason()), (code, reason));
    }
}

#[test]
fn a_code_about_the_connection_itself_is_the_relays_alone() {
    for code in [1001, 1002, 1003, 1006, 1008, 1011, 1012, 3000, 3999, 5000] {
        assert_eq!(Passed::new(code, ""), None, "{code}");
    }
}

#[test]
fn a_reason_past_what_a_close_frame_holds_is_not_passed() {
    let longest: String = "x".repeat(123);
    assert_eq!(
        Passed::new(4403, &longest).map(|p| p.reason().len()),
        Some(123)
    );
    let over: String = "x".repeat(124);
    assert_eq!(Passed::new(4403, &over), None);
}
