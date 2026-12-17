//! Unit and property tests of the text frames: the relay's frames as the daemon reads them, the
//! device's frames read strictly, and every proof written read back.

use super::{
    HELLO_MOST, challenge_frame, client_frame, open_frame, read_hello, read_proof,
    restarting_frame, throttled_frame,
};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use proptest::prelude::{prop_assert_eq, proptest};
use relay_domain::{Admission, Platform};
use relay_domain::{Challenge, Span, StreamId};

#[test]
fn the_relay_s_frames_are_written_as_the_daemon_reads_them() {
    assert_eq!(
        challenge_frame(&Challenge::new([2; 32])),
        r#"{"challenge":"AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI"}"#
    );
    let id = StreamId::parse("abcdef01").unwrap();
    assert_eq!(open_frame(&id), r#"{"open":"abcdef01"}"#);
    assert_eq!(
        restarting_frame(Span::from_millis(1234)),
        r#"{"restarting":{"inMs":1234}}"#
    );
    assert_eq!(
        throttled_frame(Span::from_millis(500)),
        r#"{"throttled":{"retryAfterMs":500}}"#
    );
}

#[test]
fn a_proof_is_read_only_whole_and_of_the_right_lengths() {
    let key = URL_SAFE_NO_PAD.encode([1; 32]);
    let sig = URL_SAFE_NO_PAD.encode([3; 64]);
    let good = format!(r#"{{"proof":{{"key":"{key}","sig":"{sig}"}}}}"#);
    assert_eq!(read_proof(&good), Some(([1; 32], [3; 64])));
    let short = URL_SAFE_NO_PAD.encode([1; 31]);
    for bad in [
        format!(r#"{{"proof":{{"key":"{short}","sig":"{sig}"}}}}"#),
        format!(r#"{{"proof":{{"key":"{key}","sig":"{key}"}}}}"#),
        format!(r#"{{"proof":{{"key":"{key}"}}}}"#),
        format!(r#"{{"proof":{{"key":"{key}","sig":"{sig}"}},"x":1}}"#),
        format!(r#"{{"proof":{{"key":"{key}=","sig":"{sig}"}}}}"#),
        String::from("not json"),
    ] {
        assert_eq!(read_proof(&bad), None, "{bad}");
    }
}

#[test]
fn a_hello_is_read_with_its_noise_key_and_bounded() {
    let noise = URL_SAFE_NO_PAD.encode([9; 32]);
    let text = format!(
        r#"{{"hello":{{"name":"Desk","hostname":"desk.local","version":"0.9.0","noise":"{noise}","later":true}}}}"#
    );
    let hello = read_hello(&text).unwrap();
    assert_eq!((hello.name(), hello.noise()), ("Desk", &[9; 32]));
    let padded = format!(
        r#"{{"hello":{{"name":"Desk","hostname":"h","version":"v","noise":"{noise}"}}}}{}"#,
        " ".repeat(HELLO_MOST)
    );
    assert!(read_hello(&padded).is_none());
    assert!(
        read_hello(r#"{"hello":{"name":"","hostname":"h","version":"v","noise":"AA"}}"#).is_none()
    );
}

/// A hello with `more` members after the four every machine sends.
fn hello_with(more: &str) -> Option<relay_domain::Hello> {
    let noise = URL_SAFE_NO_PAD.encode([9; 32]);
    read_hello(&format!(
        r#"{{"hello":{{"name":"Desk","hostname":"h","version":"v","noise":"{noise}"{more}}}}}"#
    ))
}

#[test]
fn a_hello_says_how_it_admits_and_what_it_runs_on_or_is_log_with_no_platform() {
    let said = hello_with(r#","admission":"account","platform":"macos""#).unwrap();
    assert!(said.says_admission());
    assert_eq!(said.admission(), Admission::Account);
    assert_eq!(said.platform(), Some(Platform::Macos));
    let log = hello_with(r#","admission":"log","platform":"linux""#).unwrap();
    assert_eq!(
        (log.admission(), log.platform()),
        (Admission::Log, Some(Platform::Linux))
    );
    for silent in ["", r#","admission":null,"platform":null"#] {
        let hello = hello_with(silent).unwrap();
        assert!(!hello.says_admission());
        assert_eq!(
            (hello.admission(), hello.platform()),
            (Admission::Log, None)
        );
    }
}

#[test]
fn an_admission_of_another_word_is_a_bad_hello_and_a_platform_of_another_is_not_said() {
    assert!(hello_with(r#","admission":"anyone""#).is_none());
    assert!(hello_with(r#","admission":true"#).is_none());
    let other = hello_with(r#","platform":"plan9""#).unwrap();
    assert_eq!(other.platform(), None);
}

proptest! {
    #[test]
    fn every_proof_written_is_read_back(key: [u8; 32], left: [u8; 32], right: [u8; 32]) {
        let mut sig = [0u8; 64];
        sig[..32].copy_from_slice(&left);
        sig[32..].copy_from_slice(&right);
        let text = format!(
            r#"{{"proof":{{"key":"{}","sig":"{}"}}}}"#,
            URL_SAFE_NO_PAD.encode(key),
            URL_SAFE_NO_PAD.encode(sig)
        );
        prop_assert_eq!(read_proof(&text), Some((key, sig)));
    }
}

#[test]
fn the_relays_word_on_a_streams_client_is_member_or_guest() {
    assert_eq!(client_frame(true), r#"{"client":"member"}"#);
    assert_eq!(client_frame(false), r#"{"client":"guest"}"#);
}
