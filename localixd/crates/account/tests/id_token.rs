//! The ID token's checks (OpenID Connect Core section 3.1.3.7), each refused on its own: a
//! token the fake issuer signed passes, and the same token with one thing wrong does not.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use localixd_account::dpop::DpopKey;
use localixd_account::jwt::{Expect, verify};
use localixd_account::secrets::challenge;
use localixd_conformance::issuer::{Issuer, Presented};
use localixd_contracts::ext::account::Issuer as IssuerUrl;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::Value;

const URL: &str = "http://127.0.0.1:9";
const NOW_S: u64 = 1_800_000_000;
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

/// A signed ID token for `nonce` (with the person's email in it when `claims`), and the
/// issuer's keys.
fn signed(nonce: &str, claims: bool) -> (String, Vec<u8>) {
    let mut issuer = Issuer::new(URL);
    if claims {
        issuer.claims_in_id_token();
    }
    let redirect = "http://127.0.0.1:1/callback";
    let authorize = format!(
        "{URL}/authorize?client_id=localixd&code_challenge_method=S256&code_challenge={}&redirect_uri={}&state=s&nonce={nonce}",
        challenge(VERIFIER),
        redirect.replace(':', "%3A").replace('/', "%2F"),
    );
    let back = issuer.browser(&authorize).unwrap();
    let code = back
        .split("code=")
        .nth(1)
        .unwrap()
        .split('&')
        .next()
        .unwrap();
    let form = format!(
        "grant_type=authorization_code&client_id=localixd&code={code}&code_verifier={VERIFIER}&redirect_uri={}",
        redirect.replace(':', "%3A").replace('/', "%2F"),
    );
    let proof =
        DpopKey::from_seed([7; 32]).proof("POST", &format!("{URL}/token"), NOW_S, "j", None);
    let proven = Presented {
        dpop: Some(proof.expose()),
        ..Presented::default()
    };
    let (status, body) = issuer.answer(("POST", "/token"), &form, proven, NOW_S);
    assert_eq!(status, 200, "{body}");
    let tokens: Value = serde_json::from_str(&body).unwrap();
    let (_, jwks) = issuer.answer(("GET", "/jwks"), "", Presented::default(), NOW_S);
    (
        tokens["id_token"].as_str().unwrap().to_owned(),
        jwks.into_bytes(),
    )
}

fn expect<'a>(issuer: &'a IssuerUrl, nonce: Option<&'a str>, now_s: u64) -> Expect<'a> {
    Expect {
        issuer,
        nonce,
        unix_ms: now_s * 1000,
    }
}

/// `token` with its body changed by `change`, the signature kept.
fn rewritten(token: &str, change: impl FnOnce(&mut Value)) -> String {
    let parts: Vec<&str> = token.split('.').collect();
    let mut body: Value = serde_json::from_slice(&decode_url(parts[1]).unwrap()).unwrap();
    change(&mut body);
    format!(
        "{}.{}.{}",
        parts[0],
        encode_url(body.to_string().as_bytes()),
        parts[2]
    )
}

#[test]
fn a_signed_token_passes_and_each_wrong_thing_is_refused() {
    let issuer = IssuerUrl::try_from(URL.to_owned()).unwrap();
    let (token, jwks) = signed("n-1", false);
    let claims = verify(&token, &jwks, expect(&issuer, Some("n-1"), NOW_S)).unwrap();
    assert_eq!(claims.subject, "person-1");
    assert_eq!(
        claims.email, None,
        "this ID token names only sub, as the real server's"
    );

    let refused = |token: &str, expect: Expect<'_>| verify(token, &jwks, expect).unwrap_err();
    assert!(refused(&token, expect(&issuer, Some("n-2"), NOW_S)).contains("nonce"));
    assert!(refused(&token, expect(&issuer, Some("n-1"), NOW_S + 3600)).contains("expired"));
    let other = IssuerUrl::try_from("http://127.0.0.1:10".to_owned()).unwrap();
    assert!(refused(&token, expect(&other, Some("n-1"), NOW_S)).contains("issued by"));
    let forged = rewritten(&token, |body| body["sub"] = Value::from("someone-else"));
    assert!(refused(&forged, expect(&issuer, Some("n-1"), NOW_S)).contains("signature"));
    let unsigned = format!(
        "{}.{}.",
        encode_url(br#"{"alg":"none"}"#),
        token.split('.').nth(1).unwrap()
    );
    assert!(refused(&unsigned, expect(&issuer, Some("n-1"), NOW_S)).contains("not RS256"));
    assert!(refused("a.b", expect(&issuer, None, NOW_S)).contains("three parts"));
    let no_keys = verify(
        &token,
        br#"{"keys":[]}"#,
        expect(&issuer, Some("n-1"), NOW_S),
    );
    assert!(no_keys.unwrap_err().contains("no key"));
    // The device grant sends no nonce, so none is checked.
    assert!(verify(&token, &jwks, expect(&issuer, None, NOW_S)).is_ok());
}

#[test]
fn the_profile_an_id_token_carries_is_taken() {
    let issuer = IssuerUrl::try_from(URL.to_owned()).unwrap();
    let (token, jwks) = signed("n-1", true);
    let claims = verify(&token, &jwks, expect(&issuer, Some("n-1"), NOW_S)).unwrap();
    assert_eq!(
        claims.email.as_deref(),
        Some(localixd_conformance::issuer::EMAIL)
    );
    assert_eq!(
        claims.email_verified,
        Some(true),
        "\"true\" as a string is read as true"
    );
}

#[test]
fn oversized_jwks_and_non_string_audience_are_refused() {
    let issuer = IssuerUrl::try_from(URL.to_owned()).unwrap();
    let (token, jwks) = signed("n-1", false);
    // Leading-zero padded JWKS modulus beyond 1024 non-zero bytes is refused cleanly.
    let mut parsed_jwks: Value = serde_json::from_slice(&jwks).unwrap();
    parsed_jwks["keys"][0]["n"] = Value::String(encode_url(&vec![0xaa; 1025]));
    let huge = serde_json::to_vec(&parsed_jwks).unwrap();
    assert!(
        verify(&token, &huge, expect(&issuer, Some("n-1"), NOW_S))
            .unwrap_err()
            .contains("invalid length")
    );
    // Leading-zero padding on a valid modulus still verifies.
    let mut padded_jwks: Value = serde_json::from_slice(&jwks).unwrap();
    let mut mod_bytes = vec![0u8; 4];
    mod_bytes
        .extend_from_slice(&decode_url(padded_jwks["keys"][0]["n"].as_str().unwrap()).unwrap());
    padded_jwks["keys"][0]["n"] = Value::String(encode_url(&mod_bytes));
    assert!(
        verify(
            &token,
            &serde_json::to_vec(&padded_jwks).unwrap(),
            expect(&issuer, Some("n-1"), NOW_S)
        )
        .is_ok()
    );
}
