//! Unit tests of the ids: a device id from a key's digest (the shared interop vector of
//! docs/RELAY.md), what a client or a machine may name.

use super::{DeviceId, StreamId};

/// The SHA-256 of the public key of the Ed25519 secret key of 32 bytes `0x01`.
const KEY_DIGEST: &str = "34750f98bd59fcfc946da45aaabe933be154a4b5094e1c4abf42866505f3c97e";

fn bytes32(hex: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(hex.get(2 * i..2 * i + 2).unwrap(), 16).unwrap();
    }
    out
}

#[test]
fn a_device_is_the_first_half_of_its_key_digest_in_hex() {
    let id = DeviceId::of_key_digest(&bytes32(KEY_DIGEST));
    assert_eq!(id.as_str(), "34750f98bd59fcfc946da45aaabe933b");
    assert_eq!(id.short(), "34750f98");
    assert_eq!(DeviceId::parse(id.as_str()), Some(id));
}

#[test]
fn a_named_device_is_32_lowercase_hex_digits() {
    for bad in [
        "",
        "34750F98BD59FCFC946DA45AAABE933B",
        "34750f98bd59fcfc946da45aaabe933",
        "x".repeat(32).as_str(),
    ] {
        assert_eq!(DeviceId::parse(bad), None, "{bad}");
    }
}

#[test]
fn a_stream_id_is_a_path_segment_and_never_spare() {
    assert!(StreamId::parse("s7Hq2LmX9pRt4vWz").is_some());
    assert!(StreamId::parse(&"a".repeat(128)).is_some());
    for bad in [
        "spare",
        "short",
        "has/slash",
        "has space1",
        "dot.dot.dot",
        &"a".repeat(129),
    ] {
        assert_eq!(StreamId::parse(bad), None, "{bad}");
    }
    let made = StreamId::from_random(&[0xab; 16]);
    assert_eq!(made.as_str(), "ab".repeat(16));
    assert_eq!(StreamId::parse(made.as_str()), Some(made));
}
