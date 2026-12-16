//! Unit tests of the local adapters: the challenge is the base64url SHA-256 of its text (the
//! digest of FIPS 180-2's "abc"), random tokens are of the length asked and never twice the same.

use super::{OsRandomness, Sha256Digests};
use session_application::{Digests, Randomness};

#[test]
fn the_challenge_is_the_base64url_sha256_of_its_text() {
    assert_eq!(
        Sha256Digests.s256("abc"),
        "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0"
    );
}

#[test]
fn random_tokens_are_long_enough_and_differ() {
    let (a, b) = (OsRandomness.token(32), OsRandomness.token(32));
    assert_eq!(a.len(), 43);
    assert_ne!(a, b);
    assert_eq!(OsRandomness.session_id().as_str().len(), 32);
}
