//! Unit tests of the claims read: `aud` as a string or an array, the logout event and a nonce
//! noticed, an access token's `exp`.

use super::{id_claims, logout_claims, payload_exp, payload_gid};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;

fn token(claims: &serde_json::Value) -> String {
    format!("e30.{}.c2ln", URL_SAFE_NO_PAD.encode(claims.to_string()))
}

#[test]
fn an_id_tokens_audience_is_a_string_or_an_array() {
    let one = id_claims(&token(
        &json!({"iss":"i","aud":"code-web","sub":"s","sid":"x","nonce":"n","exp":5}),
    ))
    .unwrap();
    assert_eq!(
        (one.aud, one.exp),
        (vec![String::from("code-web")], Some(5))
    );
    let many = id_claims(&token(&json!({"aud":["a","code-web"]}))).unwrap();
    assert_eq!(many.aud, ["a", "code-web"]);
    assert!(id_claims("not.a.jwt").is_none());
    for other in [json!([1]), json!(null), json!("{}")] {
        assert!(id_claims(&token(&other)).is_none(), "{other}");
    }
}

#[test]
fn a_logout_tokens_event_and_nonce_are_noticed() {
    let events = json!({"http://schemas.openid.net/event/backchannel-logout": {}});
    let c = logout_claims(&token(&json!({"events": events, "jti":"j", "iat": 3}))).unwrap();
    assert!(c.event && !c.nonce);
    let with_nonce = logout_claims(&token(&json!({"events": {}, "nonce":"n"}))).unwrap();
    assert!(!with_nonce.event && with_nonce.nonce);
    assert_eq!(payload_exp(&token(&json!({"exp": 77}))), Some(77));
}

#[test]
fn an_access_tokens_grant_id_is_read_when_it_is_a_string() {
    assert_eq!(
        payload_gid(&token(&json!({"gid": "g-1"}))),
        Some("g-1".into())
    );
    assert_eq!(payload_gid(&token(&json!({"gid": 7}))), None);
    assert_eq!(payload_gid(&token(&json!({}))), None);
    assert_eq!(payload_gid("not a token"), None);
}
