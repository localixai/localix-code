//! Unit tests of the page's wire: the two asks read strictly, the answers written as the contract
//! names their members.

use super::{BadWait, read_keep, read_ticket_ask, read_wait, session_body, ticket_body};
use session_domain::{DeviceId, Profile, Purpose};

const DEVICE: &str = "0123456789abcdef0123456789abcdef";

#[test]
fn a_ticket_ask_is_connect_with_a_device_or_enroll() {
    let connect = format!(r#"{{"purpose":"connect","device":"{DEVICE}"}}"#);
    assert_eq!(
        read_ticket_ask(connect.as_bytes()),
        Some(Purpose::Connect(DeviceId::parse(DEVICE).unwrap()))
    );
    assert_eq!(
        read_ticket_ask(br#"{"purpose":"enroll"}"#),
        Some(Purpose::Enroll)
    );
    let long = format!(r#"{{"purpose":"enroll","x":"{}"}}"#, "a".repeat(1100));
    for bad in [
        r#"{"purpose":"connect"}"#,
        r#"{"purpose":"enroll","device":"0123456789abcdef0123456789abcdef"}"#,
        r#"{"purpose":"link"}"#,
        r#"{"purpose":"enroll","more":1}"#,
        "not json",
        long.as_str(),
    ] {
        assert_eq!(read_ticket_ask(bad.as_bytes()), None, "{bad}");
    }
}

#[test]
fn a_keep_ask_names_one_device() {
    let ask = format!(r#"{{"device":"{DEVICE}"}}"#);
    assert!(read_keep(ask.as_bytes()).is_some());
    assert!(read_keep(br#"{"device":"ABC"}"#).is_none());
}

#[test]
fn the_answers_carry_the_contracts_members() {
    let profile = Profile {
        name: Some(String::from("Ada")),
        ..Profile::default()
    };
    let body: serde_json::Value = serde_json::from_slice(&session_body(
        "https://id",
        "ada",
        "https://r",
        "code-web",
        &profile,
    ))
    .unwrap();
    assert_eq!(body["signedIn"], true);
    assert_eq!(body["account"]["sub"], "ada");
    assert_eq!(body["profile"]["email"], serde_json::Value::Null);
    let ticket: serde_json::Value = serde_json::from_slice(&ticket_body("t", "d", 30, 99)).unwrap();
    assert_eq!(
        ticket,
        serde_json::json!({"ticket":"t","tokenDigest":"d","expiresIn":30,"deadline":99})
    );
}

#[test]
fn a_wait_is_one_revision_of_letters_and_digits_or_none() {
    assert_eq!(read_wait(None), Ok(None));
    assert_eq!(read_wait(Some("x=1")), Ok(None));
    assert_eq!(read_wait(Some("wait=00ff")), Ok(Some("00ff".into())));
    for bad in ["wait=", "wait=a-b", "wait=a&wait=b"] {
        assert_eq!(read_wait(Some(bad)), Err(BadWait), "{bad}");
    }
    assert_eq!(
        read_wait(Some(&format!("wait={}", "a".repeat(65)))),
        Err(BadWait)
    );
}
