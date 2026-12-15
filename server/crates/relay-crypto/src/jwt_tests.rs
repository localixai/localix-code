//! Unit tests of the JWS core: three parts or nothing, and the header rules.

use super::parse;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;

fn token(header: &serde_json::Value) -> String {
    let h = URL_SAFE_NO_PAD.encode(header.to_string());
    let c = URL_SAFE_NO_PAD.encode("{}");
    format!("{h}.{c}.AA")
}

#[test]
fn only_three_parts_of_json_objects_parse() {
    assert!(parse("a.b").is_none());
    assert!(parse("a.b.c.d").is_none());
    assert!(parse(&token(&json!({"alg": "RS256"}))).is_some());
    assert!(parse(&token(&json!([1]))).is_none());
}

#[test]
fn only_rs256_with_a_kid_and_no_key_pointer_names_a_key() {
    let kid =
        |h: serde_json::Value| parse(&token(&h)).and_then(|p| p.rs256_kid().map(String::from));
    assert_eq!(
        kid(json!({"alg": "RS256", "kid": "k"})),
        Some(String::from("k"))
    );
    assert_eq!(kid(json!({"alg": "RS256"})), None);
    assert_eq!(kid(json!({"alg": "none", "kid": "k"})), None);
    assert_eq!(kid(json!({"alg": "HS256", "kid": "k"})), None);
    assert_eq!(
        kid(json!({"alg": "RS256", "kid": "k", "jku": "http://x"})),
        None
    );
    assert_eq!(kid(json!({"alg": "RS256", "kid": "k", "jwk": {}})), None);
}
