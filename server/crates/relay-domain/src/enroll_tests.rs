//! Unit tests of a kept enrollment: each step's change of the record, the first accept winning,
//! the deadlines as moments that a resume never restarts, declines that end a request only when
//! every online device declined, and the enrollment code's recorded vectors, which the relay never
//! computes.

use super::{CancelReason, Ending, EnrollRules, Enrollment, Stage, StepRefused};
use crate::trust::tests::{hex, noise, public, sign_with};
use crate::{DeviceId, Span, Timestamp};
use alloc::string::String;
use alloc::vec::Vec;
use sha2::{Digest as _, Sha256};

pub(crate) const RULES: EnrollRules = EnrollRules {
    request_ttl: Span::from_secs(300),
    window: Span::from_secs(600),
    block: Span::from_secs(3600),
    requests_most: 3,
    requests_per_device_most: 2,
    refusals_most: 3,
    reveal: Span::from_secs(60),
    outcome: Span::from_secs(600),
};

pub(crate) fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

pub(crate) const fn at(secs: u64) -> Timestamp {
    Timestamp::from_secs(secs)
}

fn asked() -> Enrollment {
    Enrollment::new(&RULES, ([7; 16], device(9)), String::from("req"), at(1000))
}

#[test]
fn a_request_keeps_its_frame_and_its_moments() {
    let e = asked();
    assert_eq!((e.stage, e.revision, e.ending), (Stage::Waiting, 1, None));
    assert_eq!(e.expires, at(1300));
    assert_eq!(e.kept_until, at(1900));
    assert_eq!(e.deadline(), at(1300));
}

#[test]
fn the_first_accept_wins_and_a_later_one_is_told_accepted() {
    let mut e = asked();
    assert_eq!(
        e.accept(&RULES, (&device(1), String::from("acc")), at(1010)),
        Ok(())
    );
    assert_eq!(e.accepter(), Some(&device(1)));
    assert_eq!(e.reveal_by, Some(at(1070)));
    let later = e.accept(&RULES, (&device(2), String::from("acc2")), at(1011));
    assert_eq!(later, Err(StepRefused::Answered(CancelReason::Accepted)));
    let own = e.accept(&RULES, (&device(9), String::from("x")), at(1011));
    assert_eq!(own, Err(StepRefused::Dropped));
}

#[test]
fn the_reveal_is_due_sixty_seconds_after_the_accept_and_never_restarts() {
    let mut e = asked();
    e.accept(&RULES, (&device(1), String::from("acc")), at(1010))
        .unwrap();
    assert!(!e.lapse(&RULES, at(1069)));
    assert!(e.lapse(&RULES, at(1070)));
    assert_eq!(e.ending, Some(Ending::Cancelled(CancelReason::Timeout)));
    assert_eq!(e.kept_until, at(1670));
    let ended = e.accept(&RULES, (&device(2), String::from("acc")), at(1071));
    assert_eq!(ended, Err(StepRefused::Answered(CancelReason::Timeout)));
}

#[test]
fn the_request_ends_five_minutes_after_it_came_and_the_reveal_never_outlives_it() {
    let mut e = asked();
    e.accept(&RULES, (&device(1), String::from("acc")), at(1290))
        .unwrap();
    assert_eq!(e.deadline(), at(1300));
    let mut waiting = asked();
    assert!(waiting.lapse(&RULES, at(1300)));
}

#[test]
fn once_n_revealed_the_person_has_the_rest_of_the_five_minutes() {
    let mut e = asked();
    e.accept(&RULES, (&device(1), String::from("acc")), at(1010))
        .unwrap();
    e.reveal(&device(9), String::from("rev")).unwrap();
    assert_eq!(e.deadline(), at(1300));
    assert!(!e.lapse(&RULES, at(1070)));
    assert!(e.finishable_by(&device(1)));
    assert!(e.lapse(&RULES, at(1300)));
}

#[test]
fn only_n_reveals_and_only_the_accepter_finishes_after_it() {
    let mut e = asked();
    assert_eq!(
        e.reveal(&device(9), String::from("rev")),
        Err(StepRefused::Dropped)
    );
    e.accept(&RULES, (&device(1), String::from("acc")), at(1010))
        .unwrap();
    assert_eq!(
        e.reveal(&device(2), String::from("rev")),
        Err(StepRefused::Dropped)
    );
    assert!(!e.finishable_by(&device(1)));
    assert_eq!(e.reveal(&device(9), String::from("rev")), Ok(()));
    assert!(e.finishable_by(&device(1)));
    assert!(!e.finishable_by(&device(2)));
}

#[test]
fn a_decline_ends_the_request_only_when_every_online_device_declined() {
    let mut e = asked();
    let online = [device(1), device(2), device(9)];
    e.cancel(
        &RULES,
        (&device(1), CancelReason::Unavailable),
        &online,
        at(1001),
    )
    .unwrap();
    assert_eq!(
        (e.ending, e.declined.clone()),
        (None, Vec::from([device(1)]))
    );
    e.cancel(&RULES, (&device(2), CancelReason::Busy), &online, at(1002))
        .unwrap();
    assert_eq!(e.ending, Some(Ending::Cancelled(CancelReason::Busy)));
}

#[test]
fn a_refusal_before_the_accept_ends_it_and_after_only_the_accepters_does() {
    let mut e = asked();
    e.cancel(&RULES, (&device(2), CancelReason::Denied), &[], at(1001))
        .unwrap();
    assert_eq!(e.ending, Some(Ending::Cancelled(CancelReason::Denied)));
    let mut taken = asked();
    taken
        .accept(&RULES, (&device(1), String::from("acc")), at(1010))
        .unwrap();
    let other = taken.cancel(&RULES, (&device(2), CancelReason::Denied), &[], at(1011));
    assert_eq!(other, Err(StepRefused::Dropped));
    taken
        .cancel(
            &RULES,
            (&device(1), CancelReason::ApproverGone),
            &[],
            at(1012),
        )
        .unwrap();
    assert_eq!(
        taken.ending,
        Some(Ending::Cancelled(CancelReason::ApproverGone))
    );
    let again = taken.cancel(&RULES, (&device(9), CancelReason::User), &[], at(1013));
    assert_eq!(again, Err(StepRefused::Dropped));
}

#[test]
fn n_cancels_whatever_the_stage() {
    let mut e = asked();
    e.accept(&RULES, (&device(1), String::from("acc")), at(1010))
        .unwrap();
    e.reveal(&device(9), String::from("rev")).unwrap();
    e.cancel(&RULES, (&device(9), CancelReason::User), &[], at(1020))
        .unwrap();
    assert_eq!(e.ending, Some(Ending::Cancelled(CancelReason::User)));
}

#[test]
fn every_reason_reads_back() {
    let labels: Vec<&str> = CancelReason::ALL.iter().map(|r| r.label()).collect();
    assert!(labels.contains(&"approver_gone") && labels.contains(&"trust_conflict"));
    for reason in CancelReason::ALL {
        assert_eq!(CancelReason::parse(reason.label()), Some(reason));
    }
    assert_eq!(CancelReason::parse("Denied"), None);
}

/// The enrollment code's vectors (`localix-sas/1`), computed as N and A compute them; the relay
/// never does, so this lives with the tests alone.
fn sas() -> [String; 5] {
    let rid = [0x0b; 16];
    let (e_n, e_a) = (noise(0x21), noise(0x22));
    let mut commit = Sha256::new();
    commit.update(b"localix-sas/1 commit\0");
    commit.update(rid);
    commit.update(public(0x02));
    commit.update(e_n);
    let commit: [u8; 32] = commit.finalize().into();
    let mut t = Sha256::new();
    t.update(b"localix-sas/1 T\0");
    for part in [
        &rid[..],
        &public(0x02),
        &noise(0x12),
        &public(0x01),
        &commit,
        &e_n,
        &e_a,
    ] {
        t.update(part);
    }
    t.update([0, 3]);
    t.update(b"vps");
    t.update([0, 5]);
    t.update(b"linux");
    let t: [u8; 32] = t.finalize().into();
    let shared = x25519_dalek::StaticSecret::from([0x21; 32])
        .diffie_hellman(&x25519_dalek::PublicKey::from(e_a));
    let mut okm = [0u8; 8];
    hkdf::Hkdf::<Sha256>::new(Some(&t), shared.as_bytes())
        .expand(b"localix-sas/1 code", &mut okm)
        .unwrap();
    let code = u64::from_be_bytes(okm) % 1_000_000;
    let acc = [&b"localix-sas/1 acc\0"[..], &rid, &commit, &e_a].concat();
    let pop = [&b"localix-sas/1 pop\0"[..], &t].concat();
    [
        hex(&commit),
        hex(&t),
        alloc::format!("{code:06}"),
        hex(&sign_with(0x01, &acc)),
        hex(&sign_with(0x02, &pop)),
    ]
}

#[test]
fn the_enrollment_code_vectors_are_recorded() {
    assert_eq!(sas(), SAS.map(String::from));
}

/// `commit`, `T`, `code`, the accept's `sig` and `pop` of the enrollment vector.
const SAS: [&str; 5] = [
    "6f6be184ae63408c41fbefbab69cbb79a71afd503013692a4b0937b5c4dac34e",
    "7a69a129f2185f8af289e794daf7298913b0f9cea8d0f36b3058c45b198e302d",
    "659230",
    concat!(
        "24aec2286ee57ade6136a3bb505a7af021a12dd7e65ba394982c6e56faccdd1293c422dc2d525185",
        "d51c7b43559af922f1aa33692cc9651165761ae1d741f206",
    ),
    concat!(
        "b41f7677e388a9c3034c95ce9b47c2a8fe93a636e5175905a7c60027fa7eee8375d066cbc6ded93b",
        "0235ddf8f805815e962caeda6838f9e6c9878cc29a45c502",
    ),
];
