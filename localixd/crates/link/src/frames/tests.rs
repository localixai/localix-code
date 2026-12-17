//! The relay's frames against the recorded interop vector (`crates/e2e/tests/fixtures/interop.json`,
//! `proof`: V4) and against what a relay may send.

use super::*;

/// The recorded vectors, built into the test (P1: a pure crate's tests read no file).
const VECTORS: &str = include_str!("../../../e2e/tests/fixtures/interop.json");

fn vector() -> Value {
    serde_json::from_str::<Value>(VECTORS).unwrap()["proof"].clone()
}

fn hex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(text.get(at..at + 2).unwrap(), 16).unwrap())
        .collect()
}

#[test]
fn the_challenge_and_the_proof_are_the_vectors_frames() {
    let vector = vector();
    let frames = &vector["frames"];
    let read = challenge(frames["challenge"].as_str().unwrap()).unwrap();
    assert_eq!(read.to_vec(), hex(vector["challenge"].as_str().unwrap()));
    let key: [u8; 32] = hex(vector["public"].as_str().unwrap()).try_into().unwrap();
    let sig: [u8; 64] = hex(vector["signature"].as_str().unwrap())
        .try_into()
        .unwrap();
    assert_eq!(proof(&key, &sig), frames["proof"].as_str().unwrap());
}

#[test]
fn a_challenge_is_32_bytes_of_base64url_or_none() {
    for bad in [
        "",
        "{}",
        r#"{"challenge":"AQ"}"#,
        r#"{"challenge":1}"#,
        r#"{"challenge":"not base64!"}"#,
        "[]",
    ] {
        assert_eq!(challenge(bad), None, "{bad}");
    }
}

#[test]
fn a_hello_says_the_machine_and_stays_within_8_kib() {
    let said = hello(&Hello {
        name: "studio".to_owned(),
        hostname: "studio.local".to_owned(),
        version: "0.9.0".to_owned(),
        noise: [7; 32],
        admission: Admission::Account,
        platform: Some(Platform::Macos),
    });
    let value: Value = serde_json::from_str(&said).unwrap();
    assert_eq!(value["hello"]["name"], "studio");
    assert_eq!(value["hello"]["noise"], encode_url(&[7; 32]));
    assert_eq!(value["hello"]["admission"], "account");
    assert_eq!(value["hello"]["platform"], "macos");
    let strict = hello(&Hello {
        name: "studio".to_owned(),
        hostname: "studio.local".to_owned(),
        version: "0.9.0".to_owned(),
        noise: [7; 32],
        admission: Admission::Log,
        platform: None,
    });
    let value: Value = serde_json::from_str(&strict).unwrap();
    assert_eq!(value["hello"]["admission"], "log");
    assert!(value["hello"].get("platform").is_none(), "{strict}");
    let long = hello(&Hello {
        name: "ж".repeat(100_000),
        hostname: "h".repeat(100_000),
        version: "v".repeat(100_000),
        noise: [0; 32],
        admission: Admission::Log,
        platform: Some(Platform::Windows),
    });
    assert!(long.len() <= HELLO_MOST, "{}", long.len());
}

#[test]
fn the_relay_says_open_restarting_throttled_or_nothing_to_do() {
    assert_eq!(
        said(r#"{"open":"client-0001"}"#),
        Said::Open("client-0001".to_owned())
    );
    assert_eq!(
        said(r#"{"restarting":{"inMs":2500}}"#),
        Said::Restarting { in_ms: 2500 }
    );
    assert_eq!(
        said(r#"{"throttled":{"retryAfterMs":900}}"#),
        Said::Throttled {
            retry_after_ms: 900
        }
    );
    for other in [
        r#"{"open":1}"#,
        r#"{"restarting":{}}"#,
        "null",
        "not json",
        "{}",
    ] {
        assert_eq!(said(other), Said::Other, "{other}");
    }
}

#[test]
fn the_machines_list_is_read_whole_or_refused() {
    let noise = encode_url(&[9; 32]);
    let device = "34750f98bd59fcfc946da45aaabe933b";
    let body = json!([{ "device": device, "name": "studio", "hostname": "studio.local",
                        "version": "0.9.0", "noise": noise, "since": "2026-12-10T10:00:00Z" }]);
    let list = machines(body.to_string().as_bytes()).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!((list[0].device.as_str(), list[0].noise), (device, [9; 32]));
    assert_eq!(machines(b"[]").unwrap(), []);
    let wrong = json!([{ "device": "STUDIO", "name": "s", "hostname": "h", "version": "v",
                         "noise": noise }]);
    assert!(machines(wrong.to_string().as_bytes()).is_err());
    assert!(machines(b"{}").is_err());
    assert!(machines(b"not json").is_err());
}

#[test]
fn only_the_relays_exact_word_marks_a_stream_member_or_guest() {
    assert_eq!(client(Some(r#"{"client":"member"}"#)), Client::Member);
    assert_eq!(client(Some(r#"{ "client" : "member" }"#)), Client::Member);
    assert_eq!(client(Some(r#"{"client":"guest"}"#)), Client::Guest);
    for word in [
        None,
        Some(""),
        Some("member"),
        Some(r#""member""#),
        Some(r#"{"client":"Member"}"#),
        Some(r#"{"client":"member","also":1}"#),
        Some(r#"{"client":true}"#),
        Some(r#"{"clients":"member"}"#),
        Some(r#"[{"client":"member"}]"#),
        Some(r#"{"client":"member"}x"#),
    ] {
        assert_eq!(client(word), Client::Unmarked, "{word:?}");
    }
    assert_eq!(Client::default(), Client::Unmarked);
}
