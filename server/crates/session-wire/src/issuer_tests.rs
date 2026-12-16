//! Unit tests of the issuer's answers read: tokens, a refusal's code, UserInfo with an unverified
//! email left out.

use super::{read_token_error, read_tokens, read_userinfo};

#[test]
fn the_token_endpoints_answers() {
    let t = read_tokens(
        br#"{"access_token":"a","token_type":"Bearer","expires_in":600,"refresh_token":"r"}"#,
    )
    .unwrap();
    assert_eq!(
        (
            t.access_token.as_str(),
            t.expires_in,
            t.refresh_token.as_deref()
        ),
        ("a", 600, Some("r"))
    );
    assert!(read_tokens(br#"{"error":"invalid_grant"}"#).is_none());
    assert_eq!(
        read_token_error(br#"{"error":"invalid_grant"}"#).as_deref(),
        Some("invalid_grant")
    );
}

#[test]
fn userinfo_keeps_only_a_verified_email() {
    let (sub, p) = read_userinfo(
        br#"{"sub":"ada","email":"a@x","email_verified":false,"preferred_username":"ada"}"#,
    )
    .unwrap();
    assert_eq!(
        (sub.as_str(), p.email, p.login.as_deref()),
        ("ada", None, Some("ada"))
    );
}
