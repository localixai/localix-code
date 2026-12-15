//! Unit tests of enrollment across accounts: each account's requests are its own, the relay's
//! clock judges them, and an account with nothing to remember is let go.

use super::Enrolling;
use crate::ports::Ticks;
use relay_domain::Sub;
use relay_domain::{Acceptance, Asked, CancelReason, DeviceId, EnrollRules, Moment, Span};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

struct Clock(AtomicU64);

impl Ticks for Clock {
    fn now(&self) -> Moment {
        Moment::from_millis(self.0.load(Ordering::SeqCst))
    }
}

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

#[test]
fn accounts_enroll_apart_and_go_when_idle() {
    let clock = Arc::new(Clock(AtomicU64::new(0)));
    let enrolling: Enrolling<&str> = Enrolling::new(RULES, Arc::clone(&clock) as _);
    let (one, two) = (Sub::new("one"), Sub::new("two"));
    for n in 0..3u8 {
        assert_eq!(
            enrolling.request(&one, ([n; 16], device(9)), "req"),
            Asked::Forward
        );
    }
    assert_eq!(
        enrolling.request(&one, ([5; 16], device(9)), "req"),
        Asked::Limited
    );
    assert_eq!(
        enrolling.request(&two, ([5; 16], device(8)), "other"),
        Asked::Forward
    );
    accepts_and_lets_go(&enrolling, &clock);
}

/// Account `two` accepts its own request alone; both are let go once their windows pass.
fn accepts_and_lets_go(enrolling: &Enrolling<&str>, clock: &Clock) {
    let (one, two) = (Sub::new("one"), Sub::new("two"));
    assert_eq!(enrolling.waiting(&two, &device(1)), ["other"]);
    assert_eq!(
        enrolling.accept(&two, &[5; 16], &device(1)),
        Acceptance::First(device(8))
    );
    assert_eq!(
        enrolling.accept(&one, &[5; 16], &device(1)),
        Acceptance::Refused(CancelReason::Timeout)
    );
    clock.0.store(601_000, Ordering::SeqCst);
    assert_eq!(enrolling.waiting(&one, &device(1)), [] as [&str; 0]);
    assert_eq!(enrolling.waiting(&two, &device(1)), [] as [&str; 0]);
    assert!(
        enrolling.accounts.lock().unwrap().is_empty(),
        "both accounts are let go"
    );
}
