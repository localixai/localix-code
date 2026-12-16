//! Unit tests of the JWS reader: only RS256 with a `kid` and no key pointer names a key.

use super::parse;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;

fn token(header: &serde_json::Value) -> String {
    format!("{}.e30.c2ln", URL_SAFE_NO_PAD.encode(header.to_string()))
}

#[test]
fn only_rs256_with_a_kid_and_no_key_pointer_names_a_key() {
    assert_eq!(
        parse(&token(&json!({"alg":"RS256","kid":"k1"})))
            .unwrap()
            .rs256_kid(),
        Some("k1")
    );
    for header in [
        json!({"alg":"none","kid":"k1"}),
        json!({"alg":"HS256","kid":"k1"}),
        json!({"alg":"RS256"}),
        json!({"alg":"RS256","kid":"k1","jku":"https://x"}),
    ] {
        assert_eq!(
            parse(&token(&header)).unwrap().rs256_kid(),
            None,
            "{header}"
        );
    }
    assert!(parse("a.b").is_none());
    assert!(parse("a.b.c.d").is_none());
}
