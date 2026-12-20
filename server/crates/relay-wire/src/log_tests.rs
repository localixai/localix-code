//! Unit tests of the trust log on the wire: the page with and without a log, the answers and
//! frames as a device reads them, and the body read strictly.

use super::{
    LOG_BODY_MOST, auth_ok_frame, log_error_json, log_frame, log_page_json, log_tip_json,
    read_entry_body,
};
use relay_domain::LogState;
use serde_json::{Value, json};

fn parsed(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

#[test]
fn with_no_log_the_page_is_seq_zero_and_no_entries() {
    let page = log_page_json(&LogState::empty(), &[], false);
    assert_eq!(parsed(&page), json!({ "seq": 0, "entries": [] }));
}

#[test]
fn the_answers_and_frames_carry_hex_heads() {
    let head = [0xab; 32];
    let hex = "ab".repeat(32);
    assert_eq!(
        parsed(&log_tip_json(3, &head)),
        json!({ "seq": 3, "head": hex })
    );
    assert_eq!(
        parsed(&log_frame(0, &[0; 32])),
        json!({ "log": { "seq": 0, "head": "00".repeat(32) } })
    );
    assert_eq!(
        parsed(&log_error_json("bad_pop")),
        json!({ "type": "about:blank", "title": "Bad Request", "status": 400, "error": "bad_pop" })
    );
    assert_eq!(
        auth_ok_frame(1_700_000_000),
        r#"{"authOk":{"exp":1700000000}}"#
    );
}

#[test]
fn an_entry_body_is_read_strictly() {
    assert_eq!(
        read_entry_body(br#"{"entry":"AQID"}"#),
        Some((vec![1, 2, 3], None))
    );
    let named = br#"{"entry":"AQID","rid":"CwsLCwsLCwsLCwsLCwsLCw"}"#;
    assert_eq!(
        read_entry_body(named),
        Some((vec![1, 2, 3], Some([11; 16])))
    );
    for bad in [
        &br#"{"entry":"AQID","rid":"CwsL"}"#[..],
        br#"{"entry":"AQID=="}"#,
        br#"{"entry":"AQID","more":1}"#,
        br#"{"entry":3}"#,
        br"[]",
        b"",
    ] {
        assert_eq!(
            read_entry_body(bad),
            None,
            "{}",
            String::from_utf8_lossy(bad)
        );
    }
    let long = format!(r#"{{"entry":"{}"}}"#, "A".repeat(LOG_BODY_MOST));
    assert_eq!(read_entry_body(long.as_bytes()), None);
}
