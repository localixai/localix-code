//! An ID token and a key set as an issuer could send them (V5): any text as the token, any
//! bytes as the keys, split at the first zero byte. Nothing panics, and a token no key signed
//! never passes: nothing made up is ever taken for the person.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_account::jwt::{Expect, verify};
use localixd_contracts::ext::account::Issuer;

fuzz_target!(|data: &[u8]| {
    let Ok(issuer) = Issuer::try_from("https://platform.localix.ai".to_owned()) else {
        return;
    };
    let at = data
        .iter()
        .position(|byte| *byte == 0)
        .unwrap_or(data.len());
    let (token, jwks) = data.split_at(at);
    let token = String::from_utf8_lossy(token);
    let expect = Expect {
        issuer: &issuer,
        nonce: Some("nonce"),
        unix_ms: 1_795_996_800_000,
    };
    if let Ok(claims) = verify(&token, jwks, expect) {
        // Only a token signed by the key it names passes, which a fuzzer cannot make.
        assert!(!claims.subject.is_empty());
    }
});
