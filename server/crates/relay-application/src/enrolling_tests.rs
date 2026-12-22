//! Unit tests of enrollment over the in-test store: a request kept with its count before it is
//! told it waits, resumed by the same device with the same frame and refused otherwise, the first
//! accept winning by the revision, a deadline judged on the wall clock however often a request is
//! resumed, a trusted device's refusal counted with the request it ends and the new device's own
//! cancel never, and the outcome kept.

use super::{Asked, Cancelling, Changed, Enrolling};
use crate::Clock;
use crate::ports::tests::{Store, now_of};
use relay_domain::{
    CancelReason, DeviceId, Ending, EnrollRules, Enrollment, Span, Stage, StepRefused, Sub,
    Timestamp,
};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

const RULES: EnrollRules = EnrollRules {
    request_ttl: Span::from_secs(300),
    window: Span::from_secs(600),
    block: Span::from_secs(3600),
    requests_most: 10,
    requests_per_device_most: 2,
    refusals_most: 3,
    reveal: Span::from_secs(60),
    outcome: Span::from_secs(600),
};

#[derive(Default)]
struct Wall(AtomicU64);

impl Clock for Wall {
    fn now(&self) -> Timestamp {
        Timestamp::from_secs(self.0.load(Ordering::SeqCst))
    }
}

fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

fn account() -> Sub {
    Sub::new("person")
}

fn enrolling() -> (Enrolling, Arc<Store>, Arc<Wall>) {
    let (store, wall) = (Arc::new(Store::default()), Arc::new(Wall::default()));
    wall.0.store(1000, Ordering::SeqCst);
    let e = Enrolling::new(RULES, Arc::clone(&store) as _, Arc::clone(&wall) as _);
    (e, store, wall)
}

fn asked(e: &Enrolling, rid: u8) -> Enrollment {
    match now_of(e.request(&account(), ([rid; 16], &device(9)), "req")) {
        Ok(Asked::Kept(kept)) => kept,
        other => panic!("not kept: {other:?}"),
    }
}

fn accept(e: &Enrolling, rid: u8, by: u8) -> Changed {
    let step = |k: &mut Enrollment, rules: &EnrollRules, now| {
        k.accept(rules, (&device(by), String::from("acc")), now)
    };
    now_of(e.change(&account(), &[rid; 16], step)).unwrap()
}

#[test]
fn a_request_is_kept_before_it_is_told_it_waits() {
    let (e, store, _) = enrolling();
    let kept = asked(&e, 1);
    assert_eq!((kept.stage, kept.revision), (Stage::Waiting, 1));
    assert!(store.enrolled.lock().unwrap().contains_key(&[1; 16]));
    assert_eq!(store.bounds.lock().unwrap()[&account()].asked.len(), 1);
}

#[test]
fn the_same_request_resumes_and_another_is_dropped() {
    let (e, _, _) = enrolling();
    asked(&e, 1);
    let again = now_of(e.request(&account(), ([1; 16], &device(9)), "req")).unwrap();
    assert!(matches!(again, Asked::Resumed(k) if k.revision == 1));
    let changed = now_of(e.request(&account(), ([1; 16], &device(9)), "other")).unwrap();
    let stranger = now_of(e.request(&account(), ([1; 16], &device(8)), "req")).unwrap();
    let elsewhere = now_of(e.request(&Sub::new("other"), ([1; 16], &device(9)), "req")).unwrap();
    assert_eq!(
        (changed, stranger, elsewhere),
        (Asked::Dropped, Asked::Dropped, Asked::Dropped)
    );
}

#[test]
fn a_device_past_its_bound_is_limited_and_a_resume_counts_nothing() {
    let (e, _, _) = enrolling();
    asked(&e, 1);
    asked(&e, 2);
    now_of(e.request(&account(), ([1; 16], &device(9)), "req")).unwrap();
    let third = now_of(e.request(&account(), ([3; 16], &device(9)), "req")).unwrap();
    assert_eq!(third, Asked::Limited(600));
}

#[test]
fn the_first_accept_wins_and_the_second_is_told_accepted() {
    let (e, _, _) = enrolling();
    asked(&e, 1);
    assert!(matches!(accept(&e, 1, 1), Changed::Taken(k) if k.stage == Stage::Accepted));
    let second = accept(&e, 1, 2);
    assert!(matches!(
        second,
        Changed::Refused(StepRefused::Answered(CancelReason::Accepted), _)
    ));
    assert_eq!(accept(&e, 5, 1), Changed::Unknown);
}

#[test]
fn a_resume_never_restarts_the_deadline() {
    let (e, _, wall) = enrolling();
    asked(&e, 1);
    wall.0.store(1299, Ordering::SeqCst);
    let resumed = now_of(e.request(&account(), ([1; 16], &device(9)), "req")).unwrap();
    assert!(matches!(resumed, Asked::Resumed(k) if k.expires == Timestamp::from_secs(1300)));
}

#[test]
fn a_request_resumed_past_its_deadline_has_ended_timeout() {
    let (e, _, wall) = enrolling();
    asked(&e, 1);
    wall.0.store(1300, Ordering::SeqCst);
    let late = now_of(e.request(&account(), ([1; 16], &device(9)), "req")).unwrap();
    let ended = Some(Ending::Cancelled(CancelReason::Timeout));
    assert!(matches!(late, Asked::Resumed(k) if k.ending == ended));
    let timeout = StepRefused::Answered(CancelReason::Timeout);
    assert!(matches!(accept(&e, 1, 1), Changed::Refused(r, _) if r == timeout));
}

fn cancel(e: &Enrolling, rid: u8, (by, trusted): (u8, bool), reason: CancelReason) -> Changed {
    let by = &device(by);
    let said = Cancelling {
        by,
        trusted,
        reason,
    };
    now_of(e.cancel(&account(), &[rid; 16], said, &[])).unwrap()
}

#[test]
fn a_refusal_by_a_trusted_device_is_counted_with_the_request_it_ends() {
    let (e, store, _) = enrolling();
    asked(&e, 1);
    let denied = cancel(&e, 1, (1, true), CancelReason::Denied);
    assert!(matches!(denied, Changed::Taken(_)));
    assert_eq!(store.bounds.lock().unwrap()[&account()].refused.len(), 1);
}

#[test]
fn a_new_device_s_own_cancel_keeps_its_reason_and_counts_as_nothing() {
    let (e, store, _) = enrolling();
    asked(&e, 1);
    let reason = CancelReason::Commitment;
    let gone = cancel(&e, 1, (9, false), reason);
    assert!(matches!(gone, Changed::Taken(k) if k.ending == Some(Ending::Cancelled(reason))));
    assert_eq!(store.bounds.lock().unwrap()[&account()].refused.len(), 0);
}

#[test]
fn a_cancel_of_a_pending_device_with_no_part_in_the_request_is_dropped() {
    let (e, _, _) = enrolling();
    asked(&e, 1);
    let other = cancel(&e, 1, (8, false), CancelReason::User);
    assert!(matches!(other, Changed::Refused(StepRefused::Dropped, k) if k.ending.is_none()));
}

#[test]
fn a_removed_approver_ends_what_it_accepted_and_only_that() {
    let (e, _, _) = enrolling();
    asked(&e, 1);
    asked(&e, 2);
    accept(&e, 1, 1);
    let ended = now_of(e.approver_gone(&account(), &device(1))).unwrap();
    assert_eq!(ended.len(), 1);
    assert_eq!(
        ended[0].ending,
        Some(Ending::Cancelled(CancelReason::ApproverGone))
    );
    assert_eq!(now_of(e.waiting(&account(), &device(1))).unwrap().len(), 1);
}

#[test]
fn a_store_that_does_not_answer_is_told() {
    let (e, store, _) = enrolling();
    *store.down.lock().unwrap() = true;
    assert!(now_of(e.request(&account(), ([1; 16], &device(9)), "req")).is_err());
}

#[test]
fn an_enrollment_past_kept_until_is_treated_as_forgotten() {
    let (e, _, wall) = enrolling();
    let kept = asked(&e, 1);
    // Advance wall clock past `kept_until` without triggering any store sweep.
    wall.0.store(kept.kept_until.secs(), Ordering::SeqCst);
    assert_eq!(
        now_of(e.request(&account(), ([1; 16], &device(9)), "req")).unwrap(),
        Asked::Dropped
    );
    assert_eq!(accept(&e, 1, 1), Changed::Unknown);
}
