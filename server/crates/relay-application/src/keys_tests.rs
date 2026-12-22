//! Unit tests of the issuer's keys as held: read again once ten minutes old, so a withdrawn key
//! goes, whoever hangs up meanwhile, and left standing for an hour at most while the issuer does not
//! answer.

use super::{HeldKeys, KEYS_FRESH};
use crate::ports::{IssuerKey, IssuerKeys, KeysTaken, Ticks};
use relay_domain::{Moment, Span};
use std::future::Future;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};

/// A clock the test moves and an issuer that publishes the key it names, or does not answer.
struct Fakes {
    millis: AtomicU64,
    published: Mutex<Option<&'static str>>,
    fetches: AtomicU64,
    /// Whether the issuer takes its time: a fetch then waits in `asked` for `answer`.
    slow: AtomicBool,
    asked: Mutex<Option<KeysTaken>>,
}

impl Ticks for Fakes {
    fn now(&self) -> Moment {
        Moment::from_millis(self.millis.load(Ordering::SeqCst))
    }
}

impl IssuerKeys for Fakes {
    fn fetch(&self, taken: KeysTaken) {
        self.fetches.fetch_add(1, Ordering::SeqCst);
        if self.slow.load(Ordering::SeqCst) {
            *self.asked.lock().unwrap() = Some(taken);
        } else {
            taken(self.keys());
        }
    }
}

impl Fakes {
    fn keys(&self) -> Option<Vec<IssuerKey>> {
        let kid = (*self.published.lock().unwrap())?.into();
        let (n, e) = ("n".into(), "e".into());
        Some(vec![IssuerKey { kid, n, e }])
    }

    /// The slow issuer answers the fetch under way.
    fn answer(&self) {
        let taken = self.asked.lock().unwrap().take().unwrap();
        taken(self.keys());
    }
}

/// The keys of an issuer that publishes `k1`, read at the clock's start.
fn held() -> (HeldKeys, Arc<Fakes>) {
    let fakes = Arc::new(Fakes {
        millis: AtomicU64::new(0),
        published: Mutex::new(Some("k1")),
        fetches: AtomicU64::new(0),
        slow: AtomicBool::new(false),
        asked: Mutex::new(None),
    });
    let (issuer, ticks) = (Arc::clone(&fakes) as _, Arc::clone(&fakes) as _);
    let keys = HeldKeys::new(issuer, ticks, Span::from_secs(30));
    assert_eq!(at(&keys, &fakes, 0), (Some("k1".into()), 1));
    (keys, fakes)
}

/// The key a token is judged by `millis` after the start, and the fetches made by then.
fn at(keys: &HeldKeys, fakes: &Fakes, millis: u64) -> (Option<String>, u64) {
    fakes.millis.store(millis, Ordering::SeqCst);
    let mut cx = Context::from_waker(Waker::noop());
    let Poll::Ready(current) = pin!(keys.current()).poll(&mut cx) else {
        panic!("the fakes answer at once")
    };
    let kid = current.map(|keys| keys[0].kid.clone());
    (kid, fakes.fetches.load(Ordering::SeqCst))
}

#[test]
fn a_key_the_issuer_withdrew_goes_once_the_keys_are_ten_minutes_old() {
    let (keys, fakes) = held();
    *fakes.published.lock().unwrap() = Some("k2");
    assert_eq!(at(&keys, &fakes, 599_999), (Some("k1".into()), 1));
    assert_eq!(at(&keys, &fakes, 600_000), (Some("k2".into()), 2));
    assert_eq!(at(&keys, &fakes, 1_199_999), (Some("k2".into()), 2));
}

#[test]
fn an_issuer_that_does_not_answer_leaves_its_keys_standing_for_an_hour() {
    let (keys, fakes) = held();
    *fakes.published.lock().unwrap() = None;
    assert_eq!(at(&keys, &fakes, 600_000), (Some("k1".into()), 2));
    let within_the_gap = at(&keys, &fakes, 629_999);
    assert_eq!(within_the_gap, (Some("k1".into()), 2));
    assert_eq!(at(&keys, &fakes, 3_599_999), (Some("k1".into()), 3));
    assert_eq!(at(&keys, &fakes, 3_600_000), (None, 3));
    *fakes.published.lock().unwrap() = Some("k1");
    assert_eq!(at(&keys, &fakes, 3_630_000), (Some("k1".into()), 4));
}

/// A caller that starts a fetch `millis` after the start and hangs up before the issuer answers.
fn asked_and_gone(keys: &HeldKeys, fakes: &Fakes, millis: u64) {
    fakes.millis.store(millis, Ordering::SeqCst);
    fakes.slow.store(true, Ordering::SeqCst);
    let mut cx = Context::from_waker(Waker::noop());
    assert!(pin!(keys.current()).poll(&mut cx).is_pending());
    fakes.slow.store(false, Ordering::SeqCst);
}

#[test]
fn a_caller_that_hangs_up_does_not_keep_the_keys_from_being_read() {
    let (keys, fakes) = held();
    *fakes.published.lock().unwrap() = Some("k2");
    asked_and_gone(&keys, &fakes, 600_000);
    fakes.answer();
    assert_eq!(at(&keys, &fakes, 600_001), (Some("k2".into()), 2));
}

#[test]
fn a_caller_takes_over_the_wait_of_one_that_hung_up() {
    let (keys, fakes) = held();
    *fakes.published.lock().unwrap() = Some("k2");
    asked_and_gone(&keys, &fakes, 600_000);
    let mut next = pin!(keys.current());
    let mut cx = Context::from_waker(Waker::noop());
    assert!(next.as_mut().poll(&mut cx).is_pending());
    fakes.answer();
    let Poll::Ready(Some(current)) = next.poll(&mut cx) else {
        panic!("the issuer answered")
    };
    assert_eq!(current[0].kid, "k2");
    assert_eq!(fakes.fetches.load(Ordering::SeqCst), 2);
}

#[test]
fn callers_that_hang_up_as_each_gap_opens_never_leave_the_relay_without_keys() {
    let (keys, fakes) = held();
    let mut fetches = 1;
    for gap in 20..400 {
        let opens = gap * 30_000;
        if keys_are_old(&keys, &fakes, opens) {
            asked_and_gone(&keys, &fakes, opens);
            fakes.answer();
            fetches += 1;
        }
        assert_eq!(at(&keys, &fakes, opens + 1), (Some("k1".into()), fetches));
    }
    assert_eq!(fetches, 20, "one fetch in ten minutes, whoever hung up");
}

/// Whether a caller `millis` after the start would have the keys read again.
fn keys_are_old(keys: &HeldKeys, fakes: &Fakes, millis: u64) -> bool {
    fakes.millis.store(millis, Ordering::SeqCst);
    keys.held(KEYS_FRESH).is_none()
}

#[test]
fn a_fetch_that_ends_with_no_answer_lets_its_callers_go_with_the_keys_held() {
    let (keys, fakes) = held();
    asked_and_gone(&keys, &fakes, 600_000);
    drop(fakes.asked.lock().unwrap().take());
    assert_eq!(at(&keys, &fakes, 600_001), (Some("k1".into()), 2));
    assert_eq!(at(&keys, &fakes, 630_000), (Some("k1".into()), 3));
}
