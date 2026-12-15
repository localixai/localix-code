//! The enrolment's two machines (V3): each way it ends, each deadline, and, over every order of
//! events a relay and two people can produce, that a device is added only when the code typed is
//! the code shown, that both sides end once five minutes have passed, and that every end names
//! a reason one of the events caused. Seeded, so a failure repeats.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failed property is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;
#[path = "support/pair.rs"]
mod pair;

use localixd_trust::enroll::{Out, STEP, WHOLE};
use localixd_trust::frames::{Frame, Reason};
use localixd_trust::sas::Code;
use pair::{Event, Pair, at};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

#[test]
fn the_code_typed_adds_the_device() {
    let mut pair = Pair::new();
    pair.run(&[
        Event::Show,
        Event::ToNewcomer,
        Event::ToApprover,
        Event::ApproveShown,
    ]);
    assert!(pair.posted.is_some());
    pair.run(&[Event::ToNewcomer]);
    assert!(pair.joined);
}

#[test]
fn another_code_is_a_mismatch() {
    let mut pair = Pair::new();
    pair.run(&[
        Event::Show,
        Event::ToNewcomer,
        Event::ToApprover,
        Event::ApproveOther,
    ]);
    assert!(pair.posted.is_none());
    assert_eq!(pair.approver_end, Some(Reason::Mismatch));
    pair.run(&[Event::ToNewcomer]);
    assert_eq!(pair.newcomer_end, Some(Reason::Mismatch));
}

#[test]
fn deny_ends_both() {
    let mut pair = Pair::new();
    pair.run(&[Event::Deny, Event::ToNewcomer]);
    assert_eq!(pair.approver_end, Some(Reason::Denied));
    assert_eq!(pair.newcomer_end, Some(Reason::Denied));
}

#[test]
fn no_reveal_within_a_minute_is_a_timeout() {
    let mut pair = Pair::new();
    pair.run(&[Event::Show]);
    let due = pair.approver.next_due().unwrap();
    assert_eq!(due, at(0).after(STEP));
    pair.run(&[Event::Wait(STEP.as_secs() - 1)]);
    assert_eq!(pair.approver_end, None);
    pair.run(&[Event::Wait(1)]);
    assert_eq!(pair.approver_end, Some(Reason::Timeout));
}

#[test]
fn five_minutes_end_a_request_nobody_answered() {
    let mut pair = Pair::new();
    assert_eq!(pair.newcomer.next_due(), Some(at(0).after(WHOLE)));
    pair.run(&[Event::Wait(WHOLE.as_secs())]);
    assert_eq!(pair.newcomer_end, Some(Reason::Timeout));
    assert_eq!(pair.approver_end, Some(Reason::Timeout));
}

#[test]
fn a_reveal_of_another_key_breaks_the_commitment() {
    let mut pair = Pair::new();
    pair.run(&[Event::Show, Event::ToNewcomer]);
    let rev = pair.to_approver.pop_front().unwrap();
    let Frame::Rev {
        rid,
        pop,
        entry_pop,
        ..
    } = rev
    else {
        panic!("{rev:?}")
    };
    let other = Frame::Rev {
        rid,
        eph: [9; 32],
        pop,
        entry_pop,
    };
    let out = pair.approver.frame(&other);
    assert!(out.contains(&Out::Ended(Reason::Commitment)), "{out:?}");
}

#[test]
fn an_answer_signed_by_no_device_of_the_log_is_refused() {
    let mut pair = Pair::new();
    pair.run(&[Event::Show]);
    let acc = pair.to_newcomer.pop_front().unwrap();
    let b = chains::b();
    let out = pair
        .newcomer
        .heard(at(0), &acc, Some(&b.key.public()), &b.key);
    assert!(out.contains(&Out::Ended(Reason::Commitment)), "{out:?}");
}

#[test]
fn a_second_answer_is_ignored() {
    let mut pair = Pair::new();
    pair.run(&[Event::Show]);
    let acc = pair.to_newcomer.front().unwrap().clone();
    pair.run(&[Event::ToNewcomer]);
    let b = chains::b();
    let again = pair
        .newcomer
        .heard(at(0), &acc, Some(&chains::a().key.public()), &b.key);
    assert_eq!(again, Vec::new());
}

#[test]
fn a_device_of_this_name_with_other_keys_is_a_warning() {
    let mut pair = Pair::new();
    let impostor = chains::fixed(0x07, 0x17, "vps", "linux");
    let mut log = chains::second_chain().0;
    let signer = chains::a();
    chains::push(
        &mut log,
        &signer.key,
        signer.id(),
        localixd_trust::Body::AddDevice(impostor.record(&chains::LOG)),
    );
    let out = pair.newcomer.log_grew(log.state().unwrap());
    assert!(out.contains(&Out::Impostor(impostor.id())), "{out:?}");
    assert!(out.contains(&Out::Joined), "B itself is in this log too");
}

#[test]
fn codes_read_as_people_type_them() {
    assert_eq!(Code::parse("482 913").unwrap().to_string(), "482 913");
    assert_eq!(Code::parse(" 007001 ").unwrap().to_string(), "007 001");
    for wrong in ["48291", "4829134", "48291a", ""] {
        assert!(Code::parse(wrong).is_none(), "{wrong}");
    }
}

fn event() -> impl Strategy<Value = Event> {
    prop_oneof![
        3 => Just(Event::ToNewcomer),
        3 => Just(Event::ToApprover),
        2 => Just(Event::Show),
        1 => Just(Event::ApproveShown),
        1 => Just(Event::ApproveOther),
        1 => Just(Event::Deny),
        1 => Just(Event::CancelNewcomer),
        1 => Just(Event::DropToNewcomer),
        1 => (1..400_u64).prop_map(Event::Wait),
    ]
}

proptest! {
    #![proptest_config(Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(20_261_210),
        failure_persistence: None,
        ..Config::default()
    })]

    /// Over any order of events: a device is added only with the code shown; it joins only when
    /// added; each end's reason was caused by an event; five minutes end everything.
    #[test]
    fn every_order_of_events_keeps_the_rules(events in prop::collection::vec(event(), 0..40)) {
        let mut pair = Pair::new();
        pair.run(&events);
        if let Some(typed) = pair.posted {
            prop_assert_eq!(Some(typed), pair.shown);
        }
        if pair.joined {
            prop_assert!(pair.posted.is_some());
        }
        for reason in [pair.newcomer_end, pair.approver_end].into_iter().flatten() {
            prop_assert!(pair.caused(reason), "{:?} without its cause in {:?}", reason, events);
        }
        pair.run(&[Event::Wait(WHOLE.as_secs())]);
        prop_assert!(pair.newcomer.next_due().is_none());
        prop_assert!(pair.approver.next_due().is_none());
    }
}
