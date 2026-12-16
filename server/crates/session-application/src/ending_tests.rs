//! Unit tests of how a session ends: signing out revokes at the issuer and forgets it; a logout
//! token ends its `sid`'s sessions, else its account's, and its `jti` is taken once.

use crate::testkit::{now_of, service, signed_in};
use session_domain::LogoutClaims;

fn logout(jti: &str, sid: Option<&str>, sub: Option<&str>) -> LogoutClaims {
    LogoutClaims {
        iss: Some(String::from("https://id")),
        aud: vec![String::from("code-web")],
        iat: Some(1000),
        event: true,
        nonce: false,
        jti: Some(jti.to_owned()),
        sid: sid.map(str::to_owned),
        sub: sub.map(str::to_owned),
    }
}

#[test]
fn signing_out_revokes_at_the_issuer_and_forgets_the_session() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    assert_eq!(now_of(s.sign_out(Some(&cookie))), Ok(()));
    assert_eq!(fakes.asked("revoke"), ["revoke rt-0"]);
    assert_eq!(now_of(s.current(Some(&cookie))), Ok(None));
    assert_eq!(now_of(s.sign_out(Some(&cookie))), Ok(()));
    assert_eq!(now_of(s.sign_out(None)), Ok(()));
}

#[test]
fn a_logout_token_ends_its_sid_and_no_other() {
    let (s, fakes) = service();
    let a = signed_in(&s, &fakes);
    *fakes.logout.lock().unwrap() = Some(logout("j1", Some("other"), Some("ada")));
    assert_eq!(now_of(s.back_channel("t")), Ok(true));
    assert!(
        now_of(s.current(Some(&a))).unwrap().is_some(),
        "another sid ended this session"
    );
    *fakes.logout.lock().unwrap() = Some(logout("j2", Some("s1"), None));
    assert_eq!(now_of(s.back_channel("t")), Ok(true));
    assert_eq!(now_of(s.current(Some(&a))), Ok(None));
    assert_eq!(
        fakes.asked("revoke"),
        Vec::<String>::new(),
        "the back-channel revoked"
    );
}

#[test]
fn a_logout_token_by_sub_ends_the_account_and_its_jti_is_taken_once() {
    let (s, fakes) = service();
    let b = signed_in(&s, &fakes);
    *fakes.logout.lock().unwrap() = Some(logout("j2", None, Some("eve")));
    assert_eq!(now_of(s.back_channel("t")), Ok(true));
    *fakes.logout.lock().unwrap() = Some(logout("j2", None, Some("ada")));
    assert_eq!(
        now_of(s.back_channel("t")),
        Ok(false),
        "a replayed jti was taken"
    );
    assert!(now_of(s.current(Some(&b))).unwrap().is_some());
    *fakes.logout.lock().unwrap() = Some(logout("j3", None, Some("ada")));
    assert_eq!(now_of(s.back_channel("t")), Ok(true));
    assert_eq!(now_of(s.current(Some(&b))), Ok(None));
}

#[test]
fn a_logout_token_that_does_not_hold_is_refused() {
    let (s, fakes) = service();
    assert_eq!(now_of(s.back_channel("t")), Ok(false));
    *fakes.logout.lock().unwrap() = Some(LogoutClaims {
        nonce: true,
        ..logout("j", Some("s1"), None)
    });
    assert_eq!(now_of(s.back_channel("t")), Ok(false));
    fakes.wait(500);
    *fakes.logout.lock().unwrap() = Some(logout("j", Some("s1"), None));
    assert_eq!(now_of(s.back_channel("t")), Ok(false));
}
