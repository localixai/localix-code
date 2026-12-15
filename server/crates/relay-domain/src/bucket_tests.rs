//! Unit and property tests of the byte budget: the burst passes, the rest waits for what it owes,
//! one notice an episode, and over any run no more passes than the burst and the rate allow.

use super::{Bucket, Pace, Rate};
use crate::{Moment, Span};
use proptest::collection::vec;
use proptest::prelude::{ProptestConfig, prop_assert, proptest};

const MIB: u64 = 1024 * 1024;
const RATE: Rate = Rate {
    per_second: 8 * MIB,
    burst: 32 * MIB,
};

fn at(millis: u64) -> Moment {
    Moment::from_millis(millis)
}

#[test]
fn the_burst_passes_then_the_debt_waits_with_one_notice() {
    let mut bucket = Bucket::new(RATE, at(0));
    assert_eq!(bucket.take(32 * MIB, at(0)), Pace::Pass);
    assert_eq!(
        bucket.take(8 * MIB, at(0)),
        Pace::Wait {
            span: Span::from_secs(1),
            notice: true
        }
    );
    assert_eq!(
        bucket.take(4 * MIB, at(1000)),
        Pace::Wait {
            span: Span::from_millis(500),
            notice: false
        }
    );
    assert!(!bucket.is_full(at(5000)));
    assert!(bucket.is_full(at(5500)));
    assert_eq!(bucket.take(32 * MIB, at(5500)), Pace::Pass);
    assert_eq!(
        bucket.take(1, at(5500)),
        Pace::Wait {
            span: Span::from_millis(1),
            notice: true
        }
    );
}

#[test]
fn a_bucket_fills_with_time_up_to_its_burst() {
    let mut bucket = Bucket::new(RATE, at(0));
    assert_eq!(bucket.take(32 * MIB, at(0)), Pace::Pass);
    assert_eq!(bucket.take(4 * MIB, at(500)), Pace::Pass);
    assert!(matches!(bucket.take(1, at(500)), Pace::Wait { .. }));
    assert_eq!(bucket.take(32 * MIB, at(60_000)), Pace::Pass);
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 256, ..ProptestConfig::default() })]

    /// Whatever is sent, what passed without debt is at most the burst and what the time earned.
    #[test]
    fn no_more_passes_than_the_burst_and_the_rate_allow(
        steps in vec((0..5_000u64, 0..(40 * MIB)), 1..40),
    ) {
        let mut bucket = Bucket::new(RATE, at(0));
        let (mut now, mut sent) = (0u64, 0u64);
        for (gap, bytes) in steps {
            now += gap;
            let pace = bucket.take(bytes, at(now));
            sent += bytes;
            let allowed = RATE.burst + now * RATE.per_second / 1000;
            prop_assert!(sent.saturating_sub(bucket.owed) <= allowed);
            if let Pace::Wait { span, .. } = pace {
                prop_assert!(span.millis() >= bucket.owed * 1000 / RATE.per_second);
            }
        }
    }

    /// A sender that waits as asked never owes more than the frame it just sent.
    #[test]
    fn a_sender_that_waits_as_asked_owes_at_most_its_last_frame(
        steps in vec(0..(40 * MIB), 1..40),
    ) {
        let mut bucket = Bucket::new(RATE, at(0));
        let mut now = 0u64;
        for bytes in steps {
            if let Pace::Wait { span, .. } = bucket.take(bytes, at(now)) {
                prop_assert!(bucket.owed <= bytes);
                now += span.millis();
            }
        }
    }
}
