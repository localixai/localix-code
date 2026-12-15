//! Why the short code is committed before it is revealed (V3, `docs/trust.md` "Enrolment").
//!
//! A relay that sits between the two devices answers each in the other's place, and wins when
//! the code the newcomer shows equals the code the approver checks. With the commitment, it must
//! choose its key for the newcomer before the newcomer's key is revealed, so 2^16 keys tried give
//! no more matches than chance (one in a million each). The twin: a code made from the public
//! keys alone, each side's key seen before the relay chooses its own, falls to the birthday bound
//! with the same 2^16 keys a side.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failed property is the test's failure"
)]

use std::collections::HashMap;

use localixd_e2e::{KeyPair, PublicKey};
use localixd_trust::sas::{Code, Transcript, commit};
use localixd_trust::{Limit, Text};
use sha2::{Digest as _, Sha256};

const TRIES: u32 = 1 << 16;

/// The `n`th key of a deterministic sequence, so a failure repeats.
fn key(tag: u8, n: u32) -> [u8; 32] {
    let mut seed = [tag; 32];
    seed[..4].copy_from_slice(&n.to_be_bytes());
    Sha256::digest(seed).into()
}

/// The code of the committed scheme, from the newcomer's side.
fn committed_code(newcomer: &KeyPair, approver_eph: [u8; 32], commitment: &[u8; 32]) -> Code {
    let (name, platform) = (
        Text::new("vps", Limit::Name).unwrap(),
        Text::new("linux", Limit::Platform).unwrap(),
    );
    let t = Transcript {
        rid: &[0x0b; 16],
        sign: &[2; 32],
        noise: &[3; 32],
        approver: &[4; 32],
        commit: commitment,
        newcomer_ephemeral: newcomer.public().as_bytes(),
        approver_ephemeral: &approver_eph,
        name: &name,
        platform: &platform,
    }
    .hash();
    let shared = newcomer
        .agree(&PublicKey::from_bytes(approver_eph))
        .unwrap();
    Code::derive(&shared, &t)
}

#[test]
fn a_relay_that_sees_only_the_commitment_matches_no_better_than_chance() {
    // The newcomer's key, hidden behind its commitment until the relay has answered.
    let newcomer = KeyPair::from_secret(&key(0x21, 0));
    let commitment = commit(&[0x0b; 16], &[2; 32], newcomer.public().as_bytes());
    // The code the relay's other half shows the approver: fixed before it learns anything here.
    let target = Code::parse("482913").unwrap();
    let matches = (0..TRIES)
        .filter(|n| {
            // Any 32 bytes the relay likes: it need not hold their secret to send them.
            committed_code(&newcomer, key(0x22, *n), &commitment) == target
        })
        .count();
    // Chance alone gives 2^16 / 10^6, about 0.07: three or more would be a bias.
    assert!(
        matches <= 2,
        "{matches} of {TRIES} keys reproduced the code"
    );
}

/// The twin scheme: six digits of the SHA-256 of both public keys, no commitment, no secret.
fn public_only_code(newcomer: &[u8; 32], approver: &[u8; 32]) -> u32 {
    let digest = Sha256::digest([&newcomer[..], &approver[..]].concat());
    let mut first = [0; 8];
    first.copy_from_slice(&digest[..8]);
    u32::try_from(u64::from_be_bytes(first) % 1_000_000).unwrap()
}

#[test]
fn a_code_from_public_keys_alone_is_broken_with_the_same_budget() {
    let (honest_newcomer, honest_approver) = (key(0x31, 0), key(0x32, 0));
    // Both honest keys are seen first; the relay then tries 2^16 keys on each side.
    let shown: HashMap<u32, u32> = (0..TRIES)
        .map(|n| (public_only_code(&honest_newcomer, &key(0x33, n)), n))
        .collect();
    let collision = (0..TRIES).find_map(|n| {
        let checked = public_only_code(&key(0x34, n), &honest_approver);
        shown.get(&checked).map(|m| (n, *m))
    });
    let (n, m) = collision.expect("the birthday bound gives thousands of matches");
    assert_eq!(
        public_only_code(&honest_newcomer, &key(0x33, m)),
        public_only_code(&key(0x34, n), &honest_approver),
    );
}
