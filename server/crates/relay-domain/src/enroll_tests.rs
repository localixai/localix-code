//! Unit tests of enrollment: the steps' order and who hears each, the first accept winning, a
//! request's life, the account's request limit and the block after refusals; and the enrollment
//! code's recorded vectors, which the relay never computes.

use super::{Acceptance, Asked, CancelReason, EnrollRules, Enrollments, Target};
use crate::trust::tests::{hex, noise, public, sign_with};
use crate::{DeviceId, Moment, Span};
use alloc::string::String;
use alloc::vec::Vec;
use sha2::{Digest as _, Sha256};

const RULES: EnrollRules = EnrollRules {
    request_ttl: Span::from_secs(300),
    window: Span::from_secs(600),
    block: Span::from_secs(3600),
    requests_most: 3,
    refusals_most: 3,
    reveal: Span::from_secs(60),
};

fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

fn at(secs: u64) -> Moment {
    Moment::from_millis(secs * 1000)
}

const N: u8 = 9;
const A: u8 = 1;
const B: u8 = 2;

fn asked(rid: u8) -> Enrollments<u8> {
    let mut e = Enrollments::default();
    assert_eq!(
        e.request(&RULES, ([rid; 16], device(N)), rid, at(0)),
        Asked::Forward
    );
    e
}

#[test]
fn a_device_is_not_given_its_own_request_to_answer() {
    let mut e = asked(1);
    assert_eq!(e.waiting(&RULES, &device(A), at(1)), [1]);
    assert_eq!(e.waiting(&RULES, &device(N), at(1)).len(), 0);
}

#[test]
fn a_whole_enrollment_reaches_the_right_side_at_each_step() {
    let mut e = asked(1);
    let rid = [1; 16];
    assert_eq!(e.waiting(&RULES, &device(A), at(1)), [1]);
    assert_eq!(
        e.reveal(&RULES, &rid, &device(N), at(1)),
        None,
        "nobody accepted yet"
    );
    assert_eq!(
        e.accept(&RULES, &rid, &device(A), at(2)),
        Acceptance::First(device(N))
    );
    assert_eq!(e.waiting(&RULES, &device(A), at(2)).len(), 0);
    assert_eq!(
        e.accept(&RULES, &rid, &device(B), at(3)),
        Acceptance::Refused(CancelReason::Accepted)
    );
    assert_eq!(
        e.reveal(&RULES, &rid, &device(B), at(4)),
        None,
        "only N reveals"
    );
    assert_eq!(e.reveal(&RULES, &rid, &device(N), at(4)), Some(device(A)));
    the_accepter_ends_it(&mut e);
}

/// The steps after the reveal: only the accepter is done, once.
fn the_accepter_ends_it(e: &mut Enrollments<u8>) {
    let rid = [1; 16];
    assert_eq!(
        e.done(&RULES, &rid, &device(B), at(5)),
        None,
        "only the accepter is done"
    );
    assert_eq!(e.done(&RULES, &rid, &device(A), at(5)), Some(device(N)));
    assert_eq!(
        e.done(&RULES, &rid, &device(A), at(5)),
        None,
        "the request ended"
    );
    assert!(!e.is_idle(), "the request still counts toward the limit");
    let again = e.request(&RULES, ([2; 16], device(N)), 2, at(700));
    assert_eq!(again, Asked::Forward);
}

#[test]
fn a_duplicate_request_is_dropped_and_a_late_step_times_out() {
    let mut e = asked(1);
    assert_eq!(
        e.request(&RULES, ([1; 16], device(N)), 1, at(1)),
        Asked::Duplicate
    );
    assert_eq!(
        e.accept(&RULES, &[1; 16], &device(A), at(300)),
        Acceptance::Refused(CancelReason::Timeout)
    );
    assert_eq!(e.waiting(&RULES, &device(A), at(300)).len(), 0);
}

#[test]
fn a_cancel_goes_to_the_other_side() {
    let mut e = asked(1);
    let rid = [1; 16];
    let by_n = e.cancel(&RULES, (&rid, &device(N)), CancelReason::User, at(1));
    assert_eq!(by_n, [Target::Trusted(None)]);
    let mut e = asked(1);
    let denied = e.cancel(&RULES, (&rid, &device(A)), CancelReason::Denied, at(1));
    assert_eq!(
        denied,
        [Target::Device(device(N)), Target::Trusted(Some(device(A)))]
    );
    let mut e = asked(1);
    e.accept(&RULES, &rid, &device(A), at(1));
    let by_other = e.cancel(&RULES, (&rid, &device(B)), CancelReason::Denied, at(2));
    assert!(
        by_other.is_empty(),
        "a device that did not accept is no side"
    );
    let mismatch = e.cancel(&RULES, (&rid, &device(A)), CancelReason::Mismatch, at(2));
    assert_eq!(mismatch, [Target::Device(device(N))]);
    let mut e = asked(1);
    e.accept(&RULES, &rid, &device(A), at(1));
    assert_eq!(
        e.cancel(&RULES, (&rid, &device(N)), CancelReason::User, at(2)),
        [Target::Device(device(A))]
    );
    assert_eq!(
        e.cancel(&RULES, (&rid, &device(N)), CancelReason::User, at(2))
            .len(),
        0
    );
}

#[test]
fn three_requests_in_ten_minutes_then_limited() {
    let mut e: Enrollments<u8> = Enrollments::default();
    for n in 0..3u8 {
        assert_eq!(
            e.request(&RULES, ([n; 16], device(N)), n, at(u64::from(n))),
            Asked::Forward
        );
    }
    assert_eq!(
        e.request(&RULES, ([7; 16], device(N)), 7, at(10)),
        Asked::Limited
    );
    assert_eq!(
        e.request(&RULES, ([7; 16], device(N)), 7, at(599)),
        Asked::Limited
    );
    assert_eq!(
        e.request(&RULES, ([7; 16], device(N)), 7, at(600)),
        Asked::Forward
    );
}

#[test]
fn three_refusals_in_ten_minutes_block_requests_for_an_hour() {
    let mut e: Enrollments<u8> = Enrollments::default();
    let refusals = [
        CancelReason::Denied,
        CancelReason::Mismatch,
        CancelReason::Commitment,
    ];
    for (n, reason) in (0u8..).zip(refusals) {
        let t = at(u64::from(n));
        assert_eq!(
            e.request(&RULES, ([n; 16], device(N)), n, t),
            Asked::Forward
        );
        e.cancel(&RULES, (&[n; 16], &device(A)), reason, t);
    }
    assert_eq!(
        e.request(&RULES, ([30; 16], device(N)), 0, at(601)),
        Asked::Limited
    );
    assert_eq!(
        e.request(&RULES, ([30; 16], device(N)), 0, at(3601)),
        Asked::Limited
    );
    assert_eq!(
        e.request(&RULES, ([30; 16], device(N)), 0, at(3602)),
        Asked::Forward
    );
}

#[test]
fn only_a_trusted_sides_refusal_counts() {
    let mut e: Enrollments<u8> = Enrollments::default();
    for n in 0..3u8 {
        assert_eq!(
            e.request(&RULES, ([n; 16], device(N)), n, at(u64::from(n))),
            Asked::Forward
        );
        e.cancel(
            &RULES,
            (&[n; 16], &device(N)),
            CancelReason::Denied,
            at(u64::from(n)),
        );
    }
    assert_eq!(
        e.request(&RULES, ([9; 16], device(N)), 9, at(601)),
        Asked::Forward
    );
}

#[test]
fn refusals_spread_past_the_window_do_not_block() {
    let mut e: Enrollments<u8> = Enrollments::default();
    for n in 0..3u8 {
        let t = at(u64::from(n) * 601);
        assert_eq!(
            e.request(&RULES, ([n; 16], device(N)), n, t),
            Asked::Forward
        );
        e.cancel(&RULES, (&[n; 16], &device(A)), CancelReason::Denied, t);
    }
    assert_eq!(
        e.request(&RULES, ([9; 16], device(N)), 9, at(1300)),
        Asked::Forward
    );
    let mut idle: Enrollments<u8> = Enrollments::default();
    idle.request(&RULES, ([1; 16], device(N)), 1, at(0));
    idle.cancel(&RULES, (&[1; 16], &device(N)), CancelReason::Timeout, at(0));
    let _ = idle.waiting(&RULES, &device(A), at(601));
    assert!(idle.is_idle());
}

#[test]
fn every_reason_reads_back() {
    let labels: Vec<&str> = CancelReason::ALL.iter().map(|r| r.label()).collect();
    assert_eq!(
        labels,
        [
            "denied",
            "mismatch",
            "commitment",
            "timeout",
            "accepted",
            "limited",
            "user"
        ]
    );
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
