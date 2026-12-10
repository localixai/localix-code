//! The device key against the interop vector (`fixtures/interop.json`, `proof`; V4): from a fixed
//! seed, the same PKCS #8 file, public key, device id, signed bytes and signature, which the relay
//! and any other client of it must reproduce byte for byte (`docs/link.md`, "Admission").

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "support/shared.rs"]
mod support;

use localixd_e2e::device::{self, DeviceKey};
use proptest::prelude::*;
use support::{fixture, hex, key32, str_of, to_hex};

fn vector() -> serde_json::Value {
    fixture()["proof"].clone()
}

fn challenge(vector: &serde_json::Value) -> [u8; 32] {
    key32(str_of(vector, "challenge"))
}

#[test]
fn the_seed_gives_the_recorded_key_file_public_key_and_device_id() {
    let vector = vector();
    let key = DeviceKey::from_seed(&key32(str_of(&vector, "seed")));
    assert_eq!(to_hex(key.to_pkcs8().as_slice()), str_of(&vector, "pkcs8"));
    assert_eq!(to_hex(&key.public()), str_of(&vector, "public"));
    assert_eq!(key.id(), str_of(&vector, "device"));
    assert_eq!(device::device_id(&key.public()), str_of(&vector, "device"));
    let read = DeviceKey::from_pkcs8(&hex(str_of(&vector, "pkcs8"))).unwrap();
    assert_eq!(read.public(), key.public());
}

#[test]
fn the_proof_signs_the_recorded_bytes_to_the_recorded_signature() {
    let vector = vector();
    let key = DeviceKey::from_seed(&key32(str_of(&vector, "seed")));
    let (origin, token) = (str_of(&vector, "origin"), str_of(&vector, "token"));
    let challenge = challenge(&vector);
    let message = device::proof_message(origin, &challenge, token).unwrap();
    assert_eq!(to_hex(&message), str_of(&vector, "message"));
    let signature = key.prove(origin, &challenge, token).unwrap();
    assert_eq!(to_hex(&signature), str_of(&vector, "signature"));
    assert!(device::verify_proof(
        &key.public(),
        (origin, &challenge, token),
        &signature
    ));
}

#[test]
fn a_proof_holds_for_its_own_origin_challenge_and_token_only() {
    let vector = vector();
    let key = DeviceKey::from_seed(&key32(str_of(&vector, "seed")));
    let (origin, token) = (str_of(&vector, "origin"), str_of(&vector, "token"));
    let challenge = challenge(&vector);
    let signature = key.prove(origin, &challenge, token).unwrap();
    let public = key.public();
    assert!(!device::verify_proof(
        &public,
        ("https://other.example", &challenge, token),
        &signature
    ));
    assert!(!device::verify_proof(
        &public,
        (origin, &[3; 32], token),
        &signature
    ));
    assert!(!device::verify_proof(
        &public,
        (origin, &challenge, "t.e.su"),
        &signature
    ));
    let other = DeviceKey::from_seed(&[9; 32]);
    assert!(!device::verify_proof(
        &other.public(),
        (origin, &challenge, token),
        &signature
    ));
}

#[test]
fn a_key_file_of_another_shape_is_refused() {
    let vector = vector();
    let good = hex(str_of(&vector, "pkcs8"));
    assert!(DeviceKey::from_pkcs8(&good[..47]).is_err());
    let mut x25519 = good.clone();
    // The X25519 key file's OID ends 0x6e where Ed25519's ends 0x70 (RFC 8410).
    x25519[11] = 0x6e;
    assert!(DeviceKey::from_pkcs8(&x25519).is_err());
    let mut longer = good;
    longer.push(0);
    assert!(DeviceKey::from_pkcs8(&longer).is_err());
}

#[test]
fn an_origin_longer_than_a_u16_says_is_refused() {
    let long = "h".repeat(usize::from(u16::MAX) + 1);
    assert!(device::proof_message(&long, &[0; 32], "t").is_err());
    let key = DeviceKey::from_seed(&[1; 32]);
    assert!(key.prove(&long, &[0; 32], "t").is_err());
}

#[test]
fn a_generated_key_is_new_each_time_and_round_trips() {
    let one = DeviceKey::generate().unwrap();
    let two = DeviceKey::generate().unwrap();
    assert_ne!(one.public(), two.public());
    let read = DeviceKey::from_pkcs8(one.to_pkcs8().as_slice()).unwrap();
    assert_eq!(read.public(), one.public());
    assert_eq!(read.id().len(), 32);
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 64, rng_seed: proptest::test_runner::RngSeed::Fixed(39), ..ProptestConfig::default() })]

    /// Any seed's proof verifies under its own key and its id is 32 lower-case hex characters.
    #[test]
    fn every_seed_proves_and_verifies(seed in any::<[u8; 32]>(), challenge in any::<[u8; 32]>(), token in "[ -~]{1,64}") {
        let key = DeviceKey::from_seed(&seed);
        let signature = key.prove("https://relay.example", &challenge, &token).unwrap();
        prop_assert!(device::verify_proof(&key.public(), ("https://relay.example", &challenge, &token), &signature));
        prop_assert!(key.id().bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
        prop_assert_eq!(key.id().len(), 32);
    }
}
