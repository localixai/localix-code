//! Unit tests for `shared-jws`: parsing shape, RS256 and key-pointer refusal, and `TokenKind`
//! separation between access, ID and logout tokens.

use super::{TokenKind, parse};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;

fn token(header: &serde_json::Value) -> String {
    let h = URL_SAFE_NO_PAD.encode(header.to_string());
    let c = URL_SAFE_NO_PAD.encode("{}");
    format!("{h}.{c}.c2ln")
}

#[test]
fn only_three_parts_of_json_objects_parse() {
    assert!(parse("a.b").is_none());
    assert!(parse("a.b.c.d").is_none());
    assert!(parse(&token(&json!({"alg": "RS256"}))).is_some());
    for other in ["[1]", "null", "\"{}\"", "7", "{} {}"] {
        let part = URL_SAFE_NO_PAD.encode(other);
        assert!(parse(&format!("{part}.e30.c2ln")).is_none(), "{other}");
        assert!(parse(&format!("e30.{part}.c2ln")).is_none(), "{other}");
    }
}

#[test]
fn key_pointers_and_other_algs_are_refused_for_every_kind() {
    for kind in [TokenKind::Access, TokenKind::Id, TokenKind::Logout] {
        for header in [
            json!({"alg":"none","kid":"k1","typ":"at+jwt"}),
            json!({"alg":"HS256","kid":"k1","typ":"at+jwt"}),
            json!({"alg":"RS256","typ":"at+jwt"}),
            json!({"alg":"RS256","kid":"k1","jku":"https://x","typ":"at+jwt"}),
            json!({"alg":"RS256","kid":"k1","jwk":{},"typ":"at+jwt"}),
            json!({"alg":"RS256","kid":"k1","x5u":"https://x"}),
            json!({"alg":"RS256","kid":"k1","x5c":[]}),
            json!({"alg":"RS256","kid":"k1","crit":["exp"]}),
        ] {
            assert_eq!(
                parse(&token(&header)).and_then(|p| p.rs256_kid(kind).map(str::to_owned)),
                None,
                "{kind:?} {header}"
            );
        }
    }
}

#[test]
fn access_typ_accepted_only_as_access() {
    for access_typ in ["at+jwt", "application/at+jwt", "AT+JWT"] {
        let t = token(&json!({"alg":"RS256","kid":"k1","typ":access_typ}));
        let parsed = parse(&t).unwrap();
        assert_eq!(parsed.rs256_kid(TokenKind::Access), Some("k1"));
        assert_eq!(parsed.rs256_kid(TokenKind::Id), None);
        assert_eq!(parsed.rs256_kid(TokenKind::Logout), None);
    }
}

#[test]
fn jwt_or_absent_typ_accepted_only_as_id_or_logout() {
    for other in [
        json!({"alg":"RS256","kid":"k1"}),
        json!({"alg":"RS256","kid":"k1","typ":"JWT"}),
    ] {
        let parsed = parse(&token(&other)).unwrap();
        assert_eq!(parsed.rs256_kid(TokenKind::Access), None);
        assert_eq!(parsed.rs256_kid(TokenKind::Id), Some("k1"));
        assert_eq!(parsed.rs256_kid(TokenKind::Logout), Some("k1"));
    }
}

#[test]
fn logout_typ_is_never_an_id_token_and_odd_typs_are_refused() {
    let logout = parse(&token(
        &json!({"alg":"RS256","kid":"k1","typ":"logout+jwt"}),
    ))
    .unwrap();
    assert_eq!(logout.rs256_kid(TokenKind::Logout), Some("k1"));
    assert_eq!(logout.rs256_kid(TokenKind::Id), None);
    assert_eq!(logout.rs256_kid(TokenKind::Access), None);
    for odd in [json!(1), json!(null), json!(["JWT"]), json!("dpop+jwt")] {
        let parsed = parse(&token(&json!({"alg":"RS256","kid":"k1","typ":odd}))).unwrap();
        for kind in [TokenKind::Access, TokenKind::Id, TokenKind::Logout] {
            assert_eq!(parsed.rs256_kid(kind), None, "{kind:?} {odd}");
        }
    }
}
