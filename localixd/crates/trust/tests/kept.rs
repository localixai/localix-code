//! An enrolment the relay keeps rather than carries on a socket (`docs/trust.md`, "Enrolment";
//! the relay's "Enrollment"): the newcomer comes back with the identical request after its socket
//! went and is told where it stands (`held`, then the step it missed), and one showing a code
//! whose request the relay holds unaccepted ends; an end carries the relay's
//! wait (`retryAfterMs` of `limited`); an approver that cannot take a request declines it for
//! itself (`busy`, `unavailable`), and one whose add the log refused, or that lost the exchange,
//! ends as the relay says (`trust_conflict`, `approver_gone`).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failed check is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;
#[path = "support/pair.rs"]
#[allow(
    dead_code,
    reason = "these cases drive the pair by a few of its events"
)]
mod pair;

use localixd_trust::enroll::{Out, STEP, WHOLE};
use localixd_trust::frames::{self, Frame, HeldStage, Reason};
use pair::{Event, Pair, at};

#[test]
fn the_relays_new_steps_and_reasons_read() {
    let rid = "AAAAAAAAAAAAAAAAAAAAAA";
    let held =
        format!(r#"{{"enroll":{{"held":{{"rid":"{rid}","stage":"accepted","leftMs":42000}}}}}}"#);
    let heard = frames::read(&held).unwrap();
    assert_eq!(
        heard.frame,
        Frame::Held {
            rid: [0; 16],
            stage: HeldStage::Accepted,
            left_ms: 42_000,
        }
    );
    assert_eq!(
        frames::read(&heard.frame.write()).unwrap().frame,
        heard.frame
    );
    let limited = format!(
        r#"{{"enroll":{{"cancel":{{"rid":"{rid}","reason":"limited","retryAfterMs":90000}}}}}}"#
    );
    let heard = frames::read(&limited).unwrap();
    assert_eq!(heard.retry_after_ms, Some(90_000));
    for (word, reason) in [
        ("busy", Reason::Busy),
        ("unavailable", Reason::Unavailable),
        ("approver_gone", Reason::ApproverGone),
        ("trust_conflict", Reason::TrustConflict),
    ] {
        let text = format!(r#"{{"enroll":{{"cancel":{{"rid":"{rid}","reason":"{word}"}}}}}}"#);
        let heard = frames::read(&text).unwrap();
        assert_eq!(
            heard.frame,
            Frame::Cancel {
                rid: [0; 16],
                reason
            }
        );
        assert_eq!(heard.retry_after_ms, None);
        assert_eq!(
            frames::read(&heard.frame.write()).unwrap().frame,
            heard.frame
        );
    }
}

#[test]
fn a_newcomer_comes_back_with_the_identical_request() {
    let mut pair = Pair::new();
    let Some(Out::Send(again)) = pair.newcomer.resume() else {
        panic!("a request waiting is asked again")
    };
    let first = pair.approver.request().clone();
    assert_eq!(again.write(), Frame::Req(first).write());
    // Revealed and showing its code, it asks again too; the relay's `acc` replayed is ignored.
    pair.run(&[Event::Show, Event::ToNewcomer]);
    assert!(pair.shown.is_some());
    assert!(matches!(
        pair.newcomer.resume(),
        Some(Out::Send(Frame::Req(_)))
    ));
    pair.run(&[Event::ToApprover, Event::ApproveShown, Event::ToNewcomer]);
    assert!(pair.joined);
    assert!(
        pair.newcomer.resume().is_none(),
        "an enrolment over asks nothing"
    );
}

#[test]
fn held_moves_the_newcomers_deadline_to_the_relays() {
    let mut pair = Pair::new();
    assert_eq!(pair.newcomer.next_due(), Some(at(0).after(WHOLE)));
    let rid = pair.newcomer.request().rid;
    let held = Frame::Held {
        rid,
        stage: HeldStage::Waiting,
        left_ms: 30_000,
    };
    let key = chains::b().key;
    let out = pair.newcomer.heard(at(10), &held, None, &key);
    assert_eq!(out, Vec::new());
    let due = pair.newcomer.next_due().unwrap();
    assert!(due > at(40) && due <= at(40).after(STEP), "{due:?}");
}

#[test]
fn a_newcomer_showing_a_code_ends_when_the_relay_holds_its_request_unaccepted() {
    // The relay forgot the request (its outcome kept no longer, or a store lost it) and took the
    // identical `req` said again as a new one: the accept the code came from is gone, so the code
    // can never be typed right. The newcomer ends, and says so, rather than show it on.
    let mut pair = Pair::new();
    pair.run(&[Event::Show, Event::ToNewcomer]);
    assert!(pair.shown.is_some());
    let rid = pair.newcomer.request().rid;
    let held = Frame::Held {
        rid,
        stage: HeldStage::Waiting,
        left_ms: 300_000,
    };
    let key = chains::b().key;
    let out = pair.newcomer.heard(at(20), &held, None, &key);
    assert_eq!(
        out,
        vec![
            Out::Send(Frame::Cancel {
                rid,
                reason: Reason::Timeout
            }),
            Out::Ended(Reason::Timeout)
        ]
    );
    assert!(pair.newcomer.ended());
    assert!(pair.newcomer.resume().is_none());
}

#[test]
fn an_approver_ends_as_the_relay_says_when_its_add_is_refused_or_lost() {
    let mut pair = Pair::new();
    pair.run(&[Event::Show, Event::ToNewcomer, Event::ToApprover]);
    // The log refused the add: the relay ends the request on both sides, the approver sends
    // nothing of its own.
    let out = pair.approver.refused(Reason::TrustConflict);
    assert_eq!(out, vec![Out::Ended(Reason::TrustConflict)]);
    let mut pair = Pair::new();
    pair.run(&[Event::Show, Event::ToNewcomer, Event::ToApprover]);
    let out = pair.approver.lost();
    let rid = pair.approver.request().rid;
    assert_eq!(
        out,
        vec![
            Out::Send(Frame::Cancel {
                rid,
                reason: Reason::ApproverGone
            }),
            Out::Ended(Reason::ApproverGone)
        ]
    );
    assert_eq!(pair.approver.lost(), Vec::new(), "an end is said once");
}
