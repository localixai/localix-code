//! Unit tests of the proof: the signed bytes of the shared interop vector of docs/RELAY.md, byte
//! for byte (localixd signs the same), and the typestate's two ways out.

use super::{Challenge, Challenged, proof_message};
use crate::Sub;
use crate::{Address, Close, Moment, Span};

/// SHA-256 of the bearer token `t.e.st`.
const TOKEN_DIGEST: &str = "3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c";
/// The message for the origin `https://relay.example`, the challenge of 32 bytes `0x02` and that
/// token: what the device's key of 32 bytes `0x01` signs.
const MESSAGE: &str = concat!(
    "6c6f63616c69782d72656c61792f312070726f6f6600001568747470733a2f2f72656c61792e6578616d706c650202020202020202020202020202020202020202020202020202020202020202",
    "3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c",
);

fn bytes(hex: &str) -> alloc::vec::Vec<u8> {
    (0..hex.len() / 2)
        .map(|i| u8::from_str_radix(hex.get(2 * i..2 * i + 2).unwrap(), 16).unwrap())
        .collect()
}

fn digest() -> [u8; 32] {
    bytes(TOKEN_DIGEST).try_into().unwrap()
}

fn origin() -> Address {
    Address::parse("https://relay.example").unwrap()
}

#[test]
fn the_signed_message_of_the_interop_vector_is_byte_for_byte() {
    let message = proof_message(&origin(), &Challenge::new([2; 32]), &digest());
    assert_eq!(message, bytes(MESSAGE));
    assert_eq!(&message[..22], b"localix-relay/1 proof\0");
    assert_eq!(&message[22..24], &[0x00, 0x15], "the origin is 21 bytes");
}

#[test]
fn a_signed_answer_in_time_proves_the_device_and_anything_else_is_4403() {
    let at = Moment::from_millis(1000);
    let c = Challenged::new(
        Sub::new("ada"),
        digest(),
        Challenge::new([2; 32]),
        at,
        Span::from_secs(10),
    );
    assert_eq!(c.message(&origin()), bytes(MESSAGE));
    assert_eq!(c.deadline(), Moment::from_millis(11_000));
    let key: [u8; 32] = bytes("34750f98bd59fcfc946da45aaabe933be154a4b5094e1c4abf42866505f3c97e")
        .try_into()
        .unwrap();
    let proven = c
        .clone()
        .answered((&[1; 32], &key), true, Moment::from_millis(10_999))
        .unwrap();
    assert_eq!(proven.account, Sub::new("ada"));
    assert_eq!(proven.device.as_str(), "34750f98bd59fcfc946da45aaabe933b");
    assert_eq!(proven.key, [1; 32]);
    assert_eq!(
        c.clone().answered((&[1; 32], &key), false, at),
        Err(Close::Proof)
    );
    assert_eq!(
        c.answered((&[1; 32], &key), true, Moment::from_millis(11_000)),
        Err(Close::Proof)
    );
}
