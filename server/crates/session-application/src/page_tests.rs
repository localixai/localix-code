//! Unit tests of the page's asks: the profile asked again once stale, the relay's answers passed
//! or refused as the contract maps them, a ticket's digest and deadline, a keep's new deadline.

use crate::Refusal;
use crate::testkit::{now_of, service, signed_in, tokens};
use crate::upstream::{Listed, Relayed, UserInfo};
use session_domain::{DeviceId, Profile, Purpose};

#[test]
fn the_profile_is_asked_again_once_stale() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    let first = now_of(s.view(Some(&cookie))).unwrap().unwrap();
    assert_eq!(first.profile.name.as_deref(), Some("Ada"));
    assert_eq!(fakes.asked("userinfo").len(), 1);
    fakes.wait(50);
    let profile = Profile {
        name: Some(String::from("Ada L.")),
        ..Profile::default()
    };
    *fakes.userinfo.lock().unwrap() = Some(UserInfo {
        sub: String::from("ada"),
        profile,
    });
    let later = now_of(s.view(Some(&cookie))).unwrap().unwrap();
    assert_eq!(later.profile.name.as_deref(), Some("Ada L."));
    assert_eq!(fakes.asked("userinfo"), ["userinfo at-0", "userinfo at-0"]);
    *fakes.userinfo.lock().unwrap() = None;
    fakes.wait(50);
    assert_eq!(
        now_of(s.view(Some(&cookie)))
            .unwrap()
            .unwrap()
            .profile
            .name
            .as_deref(),
        Some("Ada L.")
    );
}

#[test]
fn no_session_is_signed_out_and_a_relay_refusal_is_the_relays() {
    let (s, fakes) = service();
    assert_eq!(now_of(s.machines(None)), Err(Refusal::SignedOut));
    let cookie = signed_in(&s, &fakes);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    assert_eq!(now_of(s.machines(Some(&cookie))), Ok(b"[]".to_vec()));
    assert_eq!(now_of(s.log(Some(&cookie), "0")), Err(Refusal::Relay));
    assert_eq!(fakes.asked("machines"), ["machines relay-1"]);
}

#[test]
fn a_ticket_carries_the_tokens_digest_and_deadline() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    *fakes.relay.lock().unwrap() = Some(Relayed::Answer((String::from("t"), 30)));
    let answer = now_of(s.ticket(Some(&cookie), &Purpose::Enroll)).unwrap();
    assert_eq!(
        (answer.ticket.as_str(), answer.token_digest.as_str()),
        ("t", "s256(relay-1)")
    );
    assert_eq!((answer.expires_in, answer.deadline), (30, 1600));
    *fakes.relay.lock().unwrap() = Some(Relayed::Refused(403));
    assert_eq!(
        now_of(s.ticket(Some(&cookie), &Purpose::Enroll)),
        Err(Refusal::Untrusted)
    );
    *fakes.relay.lock().unwrap() = None;
    assert_eq!(
        now_of(s.ticket(Some(&cookie), &Purpose::Enroll)),
        Err(Refusal::Unavailable)
    );
}

#[test]
fn a_keep_asks_a_fresh_token_within_five_minutes() {
    let (s, fakes) = service();
    let cookie = signed_in(&s, &fakes);
    let device = DeviceId::parse("0123456789abcdef0123456789abcdef").unwrap();
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    assert_eq!(now_of(s.keep(Some(&cookie), &device)), Ok(4242));
    fakes.wait(301);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-2", "rt-2", 1301));
    assert_eq!(now_of(s.keep(Some(&cookie), &device)), Ok(4242));
    assert_eq!(
        fakes.asked("renew").last().map(String::as_str),
        Some("renew relay-2 0123456789abcdef0123456789abcdef")
    );
}

#[test]
fn the_computers_are_the_relays_body_as_it_came() {
    let (s, fakes) = service();
    assert_eq!(now_of(s.computers(None, None)), Err(Refusal::SignedOut));
    let cookie = signed_in(&s, &fakes);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    let listed = Listed {
        revision: Some(String::from("r1")),
        body: Some(b"[]".to_vec()),
    };
    assert_eq!(now_of(s.computers(Some(&cookie), None)), Ok(listed));
    let unchanged = Listed {
        revision: Some(String::from("r1")),
        body: None,
    };
    assert_eq!(
        now_of(s.computers(Some(&cookie), Some("r1"))),
        Ok(unchanged)
    );
    assert_eq!(
        fakes.asked("computers"),
        ["computers relay-1 -", "computers relay-1 r1"]
    );
}

#[test]
fn a_computer_is_taken_off_and_one_on_its_link_is_refused_linked() {
    let (s, fakes) = service();
    let device = DeviceId::parse(&"a".repeat(32)).unwrap();
    assert_eq!(
        now_of(s.forget_computer(None, &device)),
        Err(Refusal::SignedOut)
    );
    let cookie = signed_in(&s, &fakes);
    fakes
        .refresh
        .lock()
        .unwrap()
        .push(tokens("relay-1", "rt-1", 1000));
    assert_eq!(now_of(s.forget_computer(Some(&cookie), &device)), Ok(()));
    *fakes.forget.lock().unwrap() = Some(Relayed::Refused(409));
    assert_eq!(
        now_of(s.forget_computer(Some(&cookie), &device)),
        Err(Refusal::Linked)
    );
    *fakes.forget.lock().unwrap() = Some(Relayed::Refused(401));
    assert_eq!(
        now_of(s.forget_computer(Some(&cookie), &device)),
        Err(Refusal::Relay)
    );
    *fakes.forget.lock().unwrap() = Some(Relayed::Unreachable);
    assert_eq!(
        now_of(s.forget_computer(Some(&cookie), &device)),
        Err(Refusal::Unavailable)
    );
    assert_eq!(fakes.asked("forget").len(), 4);
}
