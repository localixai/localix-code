//! Unit tests of the relay's crypto: the shared interop vector of docs/RELAY.md signed and
//! verified byte for byte (localixd holds the same), the strict rules, and an access token of an
//! issuer read with its published keys.

use super::{AccessTokenReader, Ed25519Sha256};
use ed25519_dalek::{Signer as _, SigningKey};
use relay_application::{TokenRead, TokenReader as _};
use relay_domain::{
    Address, Challenge, ClientId, Crypto as _, DeviceId, Sub, Timestamp, proof_message,
};
use relay_testkit::{AccessClaims, TestIssuer};
use std::fmt::Write as _;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut out, b| {
        write!(out, "{b:02x}").unwrap();
        out
    })
}

/// The device key of 32 bytes `0x01`, its public half and its device id.
const PUBLIC: &str = "8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c";
const DEVICE: &str = "34750f98bd59fcfc946da45aaabe933b";
/// What it signs for the origin `https://relay.example`, the challenge of 32 bytes `0x02` and the
/// bearer token `t.e.st`.
const MESSAGE: &str = concat!(
    "6c6f63616c69782d72656c61792f312070726f6f6600001568747470733a2f2f72656c61792e6578616d706c65",
    "0202020202020202020202020202020202020202020202020202020202020202",
    "3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c",
);
const SIGNATURE: &str = concat!(
    "7b4b9b744100453984d0bc94e83f809d01c39c5c680d4bdda785742bd5f62572",
    "46e6f8ac88d98de569485ceddc145970cef2115378d2ba501eb0b5ab5048d206",
);

#[test]
fn the_interop_vector_signs_and_verifies_byte_for_byte() {
    let key = SigningKey::from_bytes(&[1; 32]);
    let public = key.verifying_key().to_bytes();
    assert_eq!(hex(&public), PUBLIC);
    assert_eq!(
        DeviceId::of_key_digest(&Ed25519Sha256.sha256(&public)).as_str(),
        DEVICE
    );
    let origin = Address::parse("https://relay.example").unwrap();
    let digest = Ed25519Sha256.sha256(b"t.e.st");
    let message = proof_message(&origin, &Challenge::new([2; 32]), &digest);
    assert_eq!(hex(&message), MESSAGE);
    let signature = key.sign(&message).to_bytes();
    assert_eq!(hex(&signature), SIGNATURE);
    assert!(Ed25519Sha256.verify(&public, &message, &signature));
    let mut flipped = signature;
    flipped[0] ^= 1;
    assert!(!Ed25519Sha256.verify(&public, &message, &flipped));
    assert!(!Ed25519Sha256.verify(&public, b"another message", &signature));
}

#[test]
fn a_small_order_key_never_verifies() {
    // The identity point with R the identity and s zero verifies every message by the lax rules.
    let mut identity = [0u8; 32];
    identity[0] = 1;
    let mut signature = [0u8; 64];
    signature[0] = 1;
    assert!(!Ed25519Sha256.verify(&identity, b"anything", &signature));
}

fn access(issuer: &TestIssuer, aud: &str) -> String {
    issuer.sign_access(&AccessClaims {
        iss: "https://account.example".into(),
        aud: aud.into(),
        scope: "openid".into(),
        sub: Sub::new("user-1"),
        client_id: ClientId::new("localixd"),
        iat: Timestamp::from_secs(1),
        exp: Timestamp::from_secs(2),
        jti: "j".into(),
    })
}

#[test]
fn an_access_token_reads_with_its_issuer_s_keys_only() {
    let issuer = TestIssuer::new(0);
    let token = access(&issuer, "https://relay.example");
    let TokenRead::Claims(claims) = AccessTokenReader.read(&token, &issuer.keys()) else {
        panic!("the token reads");
    };
    assert_eq!((claims.sub.as_str(), claims.exp), ("user-1", 2));
    assert_eq!(
        (claims.aud, claims.client_id),
        (vec!["https://relay.example".into()], "localixd".into())
    );
    let other = TestIssuer::new(1);
    assert_eq!(
        AccessTokenReader.read(&token, &other.keys()),
        TokenRead::UnknownKey
    );
    let mut forged = other.keys();
    forged[0].kid = issuer.keys()[0].kid.clone();
    assert_eq!(AccessTokenReader.read(&token, &forged), TokenRead::Bad);
    assert_eq!(
        AccessTokenReader.read("a.b.c", &issuer.keys()),
        TokenRead::Bad
    );
}

#[test]
fn an_id_token_is_not_an_access_token() {
    let issuer = TestIssuer::new(0);
    let id = issuer.sign(
        "JWT",
        &serde_json::json!({
            "iss": "https://account.example", "sub": "user-1", "aud": "localixd",
            "client_id": "localixd", "iat": 1, "exp": 2,
        }),
    );
    assert_eq!(AccessTokenReader.read(&id, &issuer.keys()), TokenRead::Bad);
}
