//! Unit tests of the pairing frames: the two shapes the daemon sends, and nothing else.

use super::{Pairing, read_pairing};
use relay_domain::{Nameplate, Span};

const PLATE: &str = "0121137c3eb14b8d52a51d92c8b59e12";

#[test]
fn the_daemon_s_two_frames_read() {
    let hold = format!(r#"{{"pairing":{{"expiresInMs":600000,"nameplate":"{PLATE}"}}}}"#);
    assert_eq!(
        read_pairing(&hold),
        Some(Pairing::Hold(
            Nameplate::parse(PLATE).unwrap(),
            Span::from_secs(600)
        ))
    );
    let paired = format!(r#"{{"paired":"{PLATE}"}}"#);
    assert_eq!(
        read_pairing(&paired),
        Some(Pairing::Withdraw(Nameplate::parse(PLATE).unwrap()))
    );
}

#[test]
fn an_invite_is_held_an_hour_at_most() {
    let hold = format!(r#"{{"pairing":{{"expiresInMs":99999999999,"nameplate":"{PLATE}"}}}}"#);
    let Some(Pairing::Hold(_, span)) = read_pairing(&hold) else {
        panic!("reads");
    };
    assert_eq!(span, Span::from_secs(3600));
}

#[test]
fn anything_else_reads_as_nothing() {
    for bad in [
        r#"{"pairing":{"expiresInMs":1,"nameplate":"zz"}}"#.to_owned(),
        format!(r#"{{"pairing":{{"nameplate":"{PLATE}"}}}}"#),
        format!(r#"{{"pairing":{{"expiresInMs":1,"nameplate":"{PLATE}","x":1}}}}"#),
        format!(r#"{{"paired":"{PLATE}","x":1}}"#),
        r#"{"paired":7}"#.to_owned(),
        format!(r#"{{"paired":"{PLATE}"{}}}"#, " ".repeat(300)),
        r#"{"hello":{}}"#.to_owned(),
    ] {
        assert_eq!(read_pairing(&bad), None, "{bad}");
    }
}
