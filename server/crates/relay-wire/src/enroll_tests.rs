//! Unit and property tests of the link's frames: each step read whole and written as read, every
//! wrong field refused, and any text read without a panic (the frames' fuzz).

use super::{
    ENROLL_MOST, LinkFrame, Request, Step, cancel_frame, enroll_frame, held_frame, limited_frame,
    read_link_frame,
};
use proptest::prelude::*;
use relay_domain::{CancelReason, DeviceId, LogField, LogText};
use serde_json::{Value, json};

fn from() -> DeviceId {
    DeviceId::of_id(&[0xcd; 16])
}

fn request() -> Step {
    Step::Request(Request {
        rid: [0x0b; 16],
        sign_pub: [2; 32],
        noise_pub: [3; 32],
        name: LogText::new(LogField::Name, "vps").unwrap(),
        platform: LogText::new(LogField::Platform, "linux").unwrap(),
        commit: [4; 32],
    })
}

#[test]
fn a_request_is_passed_on_with_the_id_of_its_device() {
    let frame: Value = serde_json::from_str(&enroll_frame(&request(), &from())).unwrap();
    let b = |n: u8, len: usize| base64_of(&vec![n; len]);
    assert_eq!(
        frame,
        json!({ "enroll": { "req": {
            "rid": b(0x0b, 16), "signPub": b(2, 32), "noisePub": b(3, 32), "name": "vps",
            "platform": "linux", "commit": b(4, 32), "from": "cd".repeat(16),
        } } })
    );
}

fn base64_of(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

#[test]
fn every_step_reads_back_as_written() {
    let steps = [
        request(),
        Step::Accept {
            rid: [1; 16],
            signer: from(),
            eph: [5; 32],
            sig: [6; 64],
        },
        Step::Reveal {
            rid: [1; 16],
            eph: [7; 32],
            pop: [8; 64],
            entry_pop: [9; 64],
        },
        Step::Done {
            rid: [1; 16],
            seq: 7,
        },
        Step::Cancel {
            rid: [1; 16],
            reason: CancelReason::Mismatch,
        },
    ];
    for step in steps {
        let text = enroll_frame(&step, &from());
        assert_eq!(
            read_link_frame(&text),
            Some(LinkFrame::Enroll(step)),
            "{text}"
        );
    }
    assert_eq!(
        cancel_frame(&[0; 16], CancelReason::Limited),
        r#"{"enroll":{"cancel":{"reason":"limited","rid":"AAAAAAAAAAAAAAAAAAAAAA"}}}"#
    );
}

#[test]
fn an_auth_frame_is_its_token() {
    assert_eq!(
        read_link_frame(r#"{"auth":"a.b.c"}"#),
        Some(LinkFrame::Auth("a.b.c".into()))
    );
    assert_eq!(read_link_frame(r#"{"auth":"a.b.c","x":1}"#), None);
}

#[test]
fn a_wrong_field_drops_the_frame() {
    let rid = base64_of(&[1; 16]);
    let bad = [
        json!({ "enroll": { "cancel": { "rid": rid, "reason": "bored" } } }),
        json!({ "enroll": { "cancel": { "rid": base64_of(&[1; 15]), "reason": "user" } } }),
        json!({ "enroll": { "acc": { "rid": rid, "signer": "XY", "eph": base64_of(&[1; 32]), "sig": base64_of(&[1; 64]) } } }),
        json!({ "enroll": { "done": { "rid": rid, "seq": -1 } } }),
        json!({ "enroll": { "nope": { "rid": rid } } }),
        json!({ "enroll": { "done": { "rid": rid, "seq": 1 } }, "extra": 1 }),
        json!({ "hello": {} }),
    ];
    for frame in bad {
        assert_eq!(read_link_frame(&frame.to_string()), None, "{frame}");
    }
    let mut renamed: Value = serde_json::from_str(&enroll_frame(&request(), &from())).unwrap();
    renamed["enroll"]["req"]["name"] = json!(" vps");
    assert_eq!(
        read_link_frame(&renamed.to_string()),
        None,
        "a name the log would refuse"
    );
    let long =
        json!({ "enroll": { "done": { "rid": rid, "seq": 1, "pad": "x".repeat(ENROLL_MOST) } } });
    assert_eq!(read_link_frame(&long.to_string()), None);
}

proptest! {
    #[test]
    fn any_text_reads_without_a_panic(text in ".{0,600}") {
        let _ = read_link_frame(&text);
    }

    #[test]
    fn any_json_of_the_frames_shape_reads_without_a_panic(
        kind in prop::sample::select(vec!["req", "acc", "rev", "done", "cancel"]),
        fields in prop::collection::btree_map("[a-zA-Z]{1,9}", "[A-Za-z0-9_-]{0,90}", 0..8),
    ) {
        let frame = json!({ "enroll": { kind: fields } });
        let _ = read_link_frame(&frame.to_string());
    }
}

#[test]
fn held_and_limited_say_where_a_request_stands_and_when_to_ask_again() {
    assert_eq!(
        held_frame(&[11; 16], relay_domain::Stage::Accepted, 59_000),
        r#"{"enroll":{"held":{"leftMs":59000,"rid":"CwsLCwsLCwsLCwsLCwsLCw","stage":"accepted"}}}"#
    );
    assert_eq!(
        limited_frame(&[11; 16], 570_000),
        r#"{"enroll":{"cancel":{"reason":"limited","retryAfterMs":570000,"rid":"CwsLCwsLCwsLCwsLCwsLCw"}}}"#
    );
    let gone = cancel_frame(&[11; 16], CancelReason::ApproverGone);
    assert!(gone.contains(r#""reason":"approver_gone""#));
}
