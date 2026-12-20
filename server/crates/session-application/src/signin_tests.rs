//! Unit tests of signing in: a flow is kept under its cookie and taken out by the callback
//! whatever comes of it; only its own state, nonce and the same `sub` at UserInfo make a session.

use crate::CallbackAsk;
use crate::testkit::{good_issuer, now_of, service, signed_in};
use session_domain::SignInAsk;
use std::sync::atomic::Ordering;

fn ask(state: &str, code: Option<&str>, error: Option<&str>) -> CallbackAsk {
    CallbackAsk {
        state: Some(state.to_owned()),
        code: code.map(str::to_owned),
        error: error.map(str::to_owned),
        iss: None,
    }
}

#[test]
fn a_sign_in_starts_at_the_issuer_and_keeps_its_flow() {
    let (s, fakes) = service();
    let started = now_of(s.start(SignInAsk::read(None, Some("1"), Some("/x"))))
        .unwrap()
        .unwrap();
    assert!(started.location.contains("quiet=true"));
    let flow = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    assert!(flow.quiet);
    assert_eq!(flow.back.as_str(), "/x");
    fakes.discovered.store(1, Ordering::SeqCst);
    assert_eq!(now_of(s.start(SignInAsk::read(None, None, None))), Ok(None));
}

#[test]
fn a_callback_without_its_flow_or_state_is_forged() {
    let (s, fakes) = service();
    let started = now_of(s.start(SignInAsk::read(None, None, Some("/x"))))
        .unwrap()
        .unwrap();
    let none = now_of(s.callback(None, ask("x", Some("c"), None), None)).unwrap();
    assert_eq!(none.location, "/?signin=forged");
    let wrong =
        now_of(s.callback(Some(&started.cookie), ask("wrong", Some("c"), None), None)).unwrap();
    assert_eq!(wrong.location, "/?signin=forged");
    assert!(
        fakes.flows.lock().unwrap().is_empty(),
        "a refused callback left its flow"
    );
    assert!(
        fakes.asked("exchange").is_empty(),
        "a forged callback exchanged its code"
    );
}

#[test]
fn the_issuers_error_returns_to_the_page() {
    let (s, fakes) = service();
    let started = now_of(s.start(SignInAsk::read(None, Some("1"), Some("/x"))))
        .unwrap()
        .unwrap();
    let state = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .unwrap()
        .state
        .clone();
    let landing = now_of(s.callback(
        Some(&started.cookie),
        ask(&state, None, Some("login_required")),
        None,
    ))
    .unwrap();
    assert_eq!(
        (landing.location.as_str(), landing.session),
        ("/x?signin=login_required", None)
    );
}

#[test]
fn a_good_callback_makes_a_session_once() {
    let (s, fakes) = service();
    let started = now_of(s.start(SignInAsk::read(None, None, Some("/m"))))
        .unwrap()
        .unwrap();
    let flow = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    good_issuer(&fakes, &flow.nonce);
    let landing = now_of(s.callback(
        Some(&started.cookie),
        ask(&flow.state, Some("c"), None),
        None,
    ))
    .unwrap();
    assert_eq!(landing.location, "/m");
    let (cookie, left) = landing.session.unwrap();
    assert_eq!(left.secs(), 1000);
    let session = now_of(s.current(Some(&cookie))).unwrap().unwrap();
    assert_eq!(
        (session.account.sub.as_str(), session.sid.as_str()),
        ("ada", "s1")
    );
    assert_eq!(
        fakes.asked("exchange"),
        [format!("exchange c {}", flow.verifier)]
    );
    let again = now_of(s.callback(
        Some(&started.cookie),
        ask(&flow.state, Some("c"), None),
        None,
    ))
    .unwrap();
    assert_eq!(
        again.location, "/?signin=forged",
        "a replayed callback was taken"
    );
}

#[test]
fn another_nonce_or_another_sub_fails() {
    let (s, fakes) = service();
    for case in ["nonce", "sub"] {
        let started = now_of(s.start(SignInAsk::read(None, None, Some("/m"))))
            .unwrap()
            .unwrap();
        let flow = fakes
            .flows
            .lock()
            .unwrap()
            .values()
            .next()
            .cloned()
            .unwrap();
        good_issuer(
            &fakes,
            if case == "nonce" {
                "other"
            } else {
                &flow.nonce
            },
        );
        if case == "sub" {
            fakes.userinfo.lock().unwrap().as_mut().unwrap().sub = String::from("eve");
        }
        let landing = now_of(s.callback(
            Some(&started.cookie),
            ask(&flow.state, Some("c"), None),
            None,
        ))
        .unwrap();
        assert_eq!(
            (landing.location.as_str(), landing.session.is_none()),
            ("/m?signin=failed", true),
            "{case}"
        );
    }
    assert!(fakes.sessions.lock().unwrap().is_empty());
}

#[test]
fn signing_in_again_ends_the_old_session() {
    let (s, fakes) = service();
    let old = signed_in(&s, &fakes);
    let started = now_of(s.start(SignInAsk::read(None, None, None)))
        .unwrap()
        .unwrap();
    let flow = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    good_issuer(&fakes, &flow.nonce);
    let landing = now_of(s.callback(
        Some(&started.cookie),
        ask(&flow.state, Some("c"), None),
        Some(&old),
    ))
    .unwrap();
    assert!(landing.session.is_some());
    assert_eq!(now_of(s.current(Some(&old))), Ok(None));
    assert_eq!(fakes.asked("revoke"), ["revoke rt-0"]);
}

#[test]
fn an_answer_naming_another_issuer_is_forged_and_makes_no_session() {
    let (s, fakes) = service();
    let started = now_of(s.start(SignInAsk::read(None, None, Some("/x"))))
        .unwrap()
        .unwrap();
    let flow = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    good_issuer(&fakes, &flow.nonce);
    let mut other = ask(&flow.state, Some("c"), None);
    other.iss = Some("https://elsewhere.example".to_owned());
    let landing = now_of(s.callback(Some(&started.cookie), other, None)).unwrap();
    assert!(
        landing.session.is_none(),
        "a session from another issuer's answer"
    );
    assert!(landing.location.contains("forged"), "{}", landing.location);
}
