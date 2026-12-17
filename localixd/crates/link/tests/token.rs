//! A token the relay refuses (`docs/link.md`, "The token"): a 401 at the dial or a 4401 close
//! never leads to a dial with the same token again. The link asks for a fresh token once
//! ([`Effect::RenewToken`]) and waits, with nothing due, until the shell gives one
//! ([`Input::Token`]); a fresh token refused as well is not renewed again: the link waits for the
//! next token the account's own refresh brings. A sign-out stops it as before.

#![allow(
    clippy::unwrap_used,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken script is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use localixd_link::{Control, DialFailure, Effect, Input, Report};
use support::{Run, nothing, settings};

fn refused(out: &[Effect]) -> bool {
    out.iter()
        .any(|effect| matches!(effect, Effect::Report(Report::TokenRefused { .. })))
}

#[test]
fn a_refused_token_is_renewed_once_and_never_dialled_again() {
    let mut s = settings();
    s.spare = false;
    let (mut run, _) = Run::start(s);
    let out = run.control(1, Control::Failed(DialFailure::Status(401)));
    assert!(refused(&out), "{out:?}");
    assert!(out.contains(&Effect::RenewToken), "{out:?}");
    assert!(!out.iter().any(|e| matches!(e, Effect::DialControl { .. })));
    // Nothing is due: no redial on a period with the token the relay refused.
    assert_eq!(run.link.next_due(), None);
    nothing(run.until(10_000_000));
    // The fresh token is dialled at once.
    let out = run.on(Input::Token);
    assert!(matches!(&out[..], [Effect::DialControl { .. }]), "{out:?}");
    assert_eq!(
        run.control(2, Control::Opened),
        [Effect::Report(Report::Up)]
    );
}

#[test]
fn a_fresh_token_refused_too_waits_for_the_next_refresh_without_asking_again() {
    let (mut run, _) = Run::start(settings());
    run.control(1, Control::Failed(DialFailure::Status(401)));
    run.on(Input::Token);
    let out = run.control(2, Control::Closed(4401));
    assert!(refused(&out), "{out:?}");
    assert!(!out.contains(&Effect::RenewToken), "{out:?}");
    assert_eq!(run.link.next_due(), None);
    // The account's own refresh brings the next token: dialled once more.
    assert!(matches!(
        &run.on(Input::Token)[..],
        [Effect::DialControl { .. }]
    ));
}

#[test]
fn an_up_link_forgets_the_refusals_and_a_spent_token_is_renewed_again() {
    let (mut run, _) = Run::start(settings());
    run.control(1, Control::Failed(DialFailure::Status(401)));
    run.on(Input::Token);
    run.control(2, Control::Opened);
    let out = run.control(2, Control::Closed(4401));
    assert!(out.contains(&Effect::RenewToken), "{out:?}");
    assert!(!run.link.is_up());
}

#[test]
fn a_token_while_the_link_runs_dials_nothing_and_a_stop_ends_the_wait() {
    let mut s = settings();
    s.spare = false;
    let (mut run, _) = Run::start(s);
    nothing(run.on(Input::Token));
    run.control(1, Control::Opened);
    nothing(run.on(Input::Token));
    run.control(1, Control::Closed(4401));
    run.on(Input::Stop);
    assert!(run.link.is_stopped());
    nothing(run.on(Input::Token));
}
