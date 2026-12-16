//! Unit tests of the seal: a token opens for its session only, under its key only, and never
//! seals twice to the same bytes.

use super::Seal;
use session_application::Sealer;
use session_domain::SessionId;

const KEY: &str = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

#[test]
fn a_sealed_token_opens_for_its_session_alone() {
    let seal = Seal::from_base64url(KEY).unwrap();
    let (a, b) = (
        SessionId::from_bytes([1; 16]),
        SessionId::from_bytes([2; 16]),
    );
    let sealed = seal.seal(&a, "refresh-token");
    assert_eq!(seal.open(&a, &sealed).as_deref(), Some("refresh-token"));
    assert_eq!(seal.open(&b, &sealed), None);
    assert_ne!(seal.seal(&a, "refresh-token"), sealed);
    let mut changed = sealed.clone();
    if let Some(last) = changed.last_mut() {
        *last ^= 1;
    }
    assert_eq!(seal.open(&a, &changed), None);
    let other = Seal::from_base64url("HxAREhMUFRYXGBkaGxwdHh8AAQIDBAUGBwgJCgsMDQ4").unwrap();
    assert_eq!(other.open(&a, &sealed), None);
}

#[test]
fn a_key_is_32_bytes_of_base64url() {
    assert!(Seal::from_base64url("c2hvcnQ").is_err());
    assert!(Seal::from_base64url("not base64!").is_err());
}
