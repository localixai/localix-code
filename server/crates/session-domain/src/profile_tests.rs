//! Unit tests of the profile: an unverified email and a picture not at https are left out.

use super::Profile;
use alloc::string::String;

#[expect(
    clippy::unnecessary_wraps,
    reason = "a claim is optional: the cases write it as one"
)]
fn s(v: &str) -> Option<String> {
    Some(String::from(v))
}

#[test]
fn only_a_verified_email_and_an_https_picture_are_kept() {
    let p = Profile::from_userinfo(s("Ada"), s("a@x"), false, s("ada"), s("http://x/p.png"));
    assert_eq!(
        (p.name.as_deref(), p.email, p.login.as_deref(), p.picture),
        (Some("Ada"), None, Some("ada"), None)
    );
    let q = Profile::from_userinfo(None, s("a@x"), true, s(""), s("https://x/p.png"));
    assert_eq!(
        (q.email.as_deref(), q.login, q.picture.as_deref()),
        (Some("a@x"), None, Some("https://x/p.png"))
    );
}
