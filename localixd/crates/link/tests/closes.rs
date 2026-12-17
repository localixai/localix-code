//! The relay's close codes and its texts of its own, as scripts of the machine
//! (`docs/link.md`, "Closes"): a newer link of the device (4409) is left to it, a restart (1012)
//! is dialled again when the relay said, a throttle is said, a refused proof or too many machines
//! is down with its reason.

#![allow(
    clippy::unwrap_used,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken script is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use std::time::Duration;

use localixd_link::{Control, Effect, RESTARTING, Report, StreamEvent};
use support::{Run, downs, nothing, settings};

fn up() -> Run {
    let mut settings = settings();
    settings.spare = false;
    let (mut run, _) = Run::start(settings);
    run.control(1, Control::Opened);
    run
}

#[test]
fn a_newer_link_of_the_device_is_left_the_relay_and_nothing_is_dialled_again() {
    let mut run = up();
    run.open(1, "client-0001");
    run.stream(1, StreamEvent::Opened);
    let out = run.control(1, Control::Closed(4409));
    assert_eq!(out, [Effect::Report(Report::Replaced)]);
    assert!(run.link.is_replaced());
    assert!(!run.link.is_up());
    // The adopted stream is the client's: it ends on its own.
    assert_eq!(run.link.next_due(), None);
    nothing(run.until(10_000_000));
    nothing(run.stream(1, StreamEvent::Ended));
    // Stop still closes what is left and says nothing else.
    nothing(run.on(localixd_link::Input::Stop));
}

#[test]
fn a_restart_said_first_is_dialled_again_after_the_relays_wait() {
    let mut run = up();
    run.now = 1000;
    nothing(run.control(
        1,
        Control::Text(r#"{"restarting":{"inMs":7000}}"#.to_owned()),
    ));
    let out = run.control(1, Control::Closed(1012));
    assert_eq!(
        downs(&out),
        [(RESTARTING.to_owned(), Duration::from_secs(7))]
    );
    nothing(run.until(7999));
    assert!(matches!(&run.until(8000)[..], [Effect::DialControl { .. }]));
}

#[test]
fn a_restart_unsaid_waits_the_first_backoff_reset() {
    let mut run = up();
    // Two failed dials double the wait; the restart starts it over.
    run.control(1, Control::Ended("the socket ended".to_owned()));
    run.next();
    run.control(2, Control::Failed(localixd_link::DialFailure::Status(503)));
    run.next();
    run.control(3, Control::Opened);
    let out = run.control(3, Control::Closed(1012));
    let [(reason, retry)] = &downs(&out)[..] else {
        panic!("{out:?}")
    };
    assert_eq!(reason, RESTARTING);
    assert!((500..=1000).contains(&retry.as_millis()), "{retry:?}");
}

#[test]
fn a_restart_wait_is_never_longer_than_the_longest_backoff() {
    let mut run = up();
    let text = r#"{"restarting":{"inMs":86400000}}"#.to_owned();
    run.control(1, Control::Text(text));
    let out = run.control(1, Control::Closed(1012));
    assert_eq!(downs(&out)[0].1, Duration::from_secs(30));
}

#[test]
fn a_restart_said_on_an_earlier_link_is_forgotten() {
    let mut run = up();
    run.control(
        1,
        Control::Text(r#"{"restarting":{"inMs":20000}}"#.to_owned()),
    );
    run.control(1, Control::Ended("the socket ended".to_owned()));
    run.next();
    run.control(2, Control::Opened);
    let out = run.control(2, Control::Closed(1012));
    assert!(downs(&out)[0].1 <= Duration::from_secs(1), "{out:?}");
}

#[test]
fn a_throttle_is_said_and_the_link_stays_up() {
    let mut run = up();
    let out = run.control(
        1,
        Control::Text(r#"{"throttled":{"retryAfterMs":2500}}"#.to_owned()),
    );
    assert_eq!(
        out,
        [Effect::Report(Report::Throttled {
            retry_after: Duration::from_millis(2500)
        })]
    );
    assert!(run.link.is_up());
}

#[test]
fn a_refused_proof_or_too_many_machines_is_down_with_its_reason() {
    let (mut run, _) = Run::start(settings());
    let out = run.control(1, Control::Closed(4403));
    assert_eq!(
        downs(&out)[0].0,
        "the relay refused this device's proof, or the account's trust log does not hold it (4403)"
    );
    run.next();
    run.control(2, Control::Opened);
    let out = run.control(2, Control::Closed(4429));
    assert_eq!(
        downs(&out)[0].0,
        "the account has more machines linked than the relay takes (4429)"
    );
}

#[test]
fn a_spent_token_waits_for_a_fresh_one_a_removal_and_a_store_down_are_down_with_their_reason() {
    let (mut run, _) = Run::start(settings());
    let out = run.control(1, Control::Closed(4401));
    assert_eq!(
        out,
        [
            Effect::Report(Report::TokenRefused {
                reason: "the relay refused the account's token: it ran out (4401)".to_owned()
            }),
            Effect::RenewToken,
        ]
    );
    run.on(localixd_link::Input::Token);
    run.control(2, Control::Opened);
    let out = run.control(2, Control::Closed(4410));
    assert_eq!(
        downs(&out)[0].0,
        "this device was removed from the account's trust log (4410)"
    );
    run.next();
    run.control(3, Control::Opened);
    let out = run.control(3, Control::Closed(1013));
    assert_eq!(downs(&out)[0].0, "the relay's store is down (1013)");
    assert!(!run.link.is_stopped());
}
