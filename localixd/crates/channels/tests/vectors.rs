//! The vectors of `tests/fixtures/vectors.json` (`docs/channels.md`): each frame written as its hex
//! and read back as itself, each message as its hex, and each refused shape refused. The page's
//! TypeScript is held to the same file.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code"
)]

use localixd_channels::{Frame, message};
use serde_json::Value;

fn hex(text: &str) -> Vec<u8> {
    text.as_bytes()
        .chunks(2)
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
        .collect()
}

fn vectors() -> Value {
    serde_json::from_str(include_str!("fixtures/vectors.json")).unwrap()
}

fn id(v: &Value) -> u32 {
    u32::try_from(v["id"].as_u64().unwrap()).unwrap()
}

fn code(v: &Value) -> u16 {
    u16::try_from(v["code"].as_u64().unwrap()).unwrap()
}

/// The frame a vector names; `owned` keeps the bytes its borrowed fields point at.
fn frame_of<'a>(v: &'a Value, owned: &'a [u8]) -> Frame<'a> {
    let (kind, f) = v.as_object().unwrap().iter().next().unwrap();
    let text = |key: &str| f[key].as_str().unwrap();
    match kind.as_str() {
        "open" => Frame::Open {
            id: id(f),
            service: text("service"),
            params: text("params").as_bytes(),
        },
        "accept" => Frame::Accept {
            id: id(f),
            params: text("params").as_bytes(),
        },
        "reject" => Frame::Reject {
            id: id(f),
            code: code(f),
            reason: text("reason"),
        },
        "data" => Frame::Data {
            id: id(f),
            bytes: owned,
        },
        "credit" => Frame::Credit {
            id: id(f),
            bytes: u32::try_from(f["bytes"].as_u64().unwrap()).unwrap(),
        },
        "end" => Frame::End { id: id(f) },
        "reset" => Frame::Reset {
            id: id(f),
            code: code(f),
            reason: text("reason"),
        },
        "goaway" => Frame::GoAway {
            code: code(f),
            reason: text("reason"),
        },
        "ping" => Frame::Ping(owned.try_into().unwrap()),
        "pong" => Frame::Pong(owned.try_into().unwrap()),
        other => panic!("no frame {other}"),
    }
}

#[test]
fn every_frame_is_written_and_read_as_its_vector() {
    for case in vectors()["frames"].as_array().unwrap() {
        let spec = &case["frame"];
        let raw = spec.as_object().unwrap().values().next().unwrap();
        let owned = match (raw.get("bytes").and_then(Value::as_str), raw.as_str()) {
            (Some(bytes), _) | (None, Some(bytes)) => hex(bytes),
            (None, None) => Vec::new(),
        };
        let frame = frame_of(spec, &owned);
        let mut written = Vec::new();
        frame.write(&mut written).unwrap();
        assert_eq!(
            written,
            hex(case["hex"].as_str().unwrap()),
            "{}",
            case["name"]
        );
        let (read, rest) = Frame::read(&written).unwrap();
        assert_eq!(read, frame, "{}", case["name"]);
        assert_eq!(rest, &[] as &[u8]);
    }
}

#[test]
fn every_message_is_its_vector() {
    for case in vectors()["messages"].as_array().unwrap() {
        let body = hex(case["body"].as_str().unwrap());
        let written = message::write(&body, case["deflate"].as_bool().unwrap()).unwrap();
        assert_eq!(
            written,
            hex(case["hex"].as_str().unwrap()),
            "{}",
            case["name"]
        );
        let mut reader = message::Reader::default();
        assert_eq!(reader.take(&written).unwrap(), vec![body]);
    }
}

#[test]
fn every_refused_shape_is_refused() {
    for case in vectors()["refused"].as_array().unwrap() {
        let bytes = hex(case["hex"].as_str().unwrap());
        assert!(Frame::read(&bytes).is_err(), "{} was read", case["name"]);
    }
}
