//! Unit tests of the account's tokens: one held is used until its margin, a refresh rotates and
//! seals the refresh token for the relay's resource, `invalid_grant` ends the session and no
//! answer keeps it.

use crate::Audience;
use crate::testkit::{now_of, service, signed_in, tokens};
use crate::upstream::TokenFailure;
use session_domain::Seconds;

#[test]
fn a_refresh_for_the_relay_names_it_and_rotates_the_sealed_token() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    let id = now_of(s.current(Some(&cookie))).unwrap().unwrap().id;
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    let held = now_of(s.token(&id, Audience::Relay, Seconds::new(60))).unwrap();
    assert_eq!(held.token, "relay-1");
    assert_eq!(fakes.asked("refresh"), ["refresh rt-0 https://code/relay"]);
    let again = now_of(s.token(&id, Audience::Relay, Seconds::new(60))).unwrap();
    assert_eq!(again.token, "relay-1");
    assert_eq!(
        fakes.asked("refresh").len(),
        1,
        "a held token was refreshed again"
    );
    fakes.wait(541);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-2", "rt-2", 1541));
    assert_eq!(
        now_of(s.token(&id, Audience::Relay, Seconds::new(60)))
            .unwrap()
            .token,
        "relay-2"
    );
    assert_eq!(fakes.asked("refresh")[1], "refresh rt-1 https://code/relay");
}

#[test]
fn the_issuers_own_token_is_held_from_the_sign_in() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    let id = now_of(s.current(Some(&cookie))).unwrap().unwrap().id;
    assert_eq!(
        now_of(s.token(&id, Audience::Issuer, Seconds::new(60)))
            .unwrap()
            .token,
        "at-0"
    );
    assert_eq!(fakes.asked("refresh"), Vec::<String>::new());
}

#[test]
fn invalid_grant_ends_the_session_and_no_answer_keeps_it() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    let id = now_of(s.current(Some(&cookie))).unwrap().unwrap().id;
    let down = now_of(s.token(&id, Audience::Relay, Seconds::new(60)));
    assert_eq!(down, Err(TokenFailure::Unavailable));
    assert!(now_of(s.current(Some(&cookie))).unwrap().is_some());
    fakes.refresh.lock().unwrap().push(Err(TokenFailure::Gone));
    assert_eq!(
        now_of(s.token(&id, Audience::Relay, Seconds::new(60))),
        Err(TokenFailure::Gone)
    );
    assert_eq!(now_of(s.current(Some(&cookie))), Ok(None));
}
