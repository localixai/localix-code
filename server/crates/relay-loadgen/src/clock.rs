//! The rig's clocks and figures: wall time for tokens, a monotonic clock for what it measures,
//! a wait for a span, and percentiles of what it measured.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Now in unix seconds.
#[expect(
    clippy::disallowed_methods,
    reason = "the rig mints tokens for the wall clock's now"
)]
pub(crate) fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// A moment, to measure from.
#[expect(clippy::disallowed_methods, reason = "the rig measures elapsed time")]
pub(crate) fn mark() -> Instant {
    Instant::now()
}

/// Waits `span`: one deadline, no timer left behind.
pub(crate) async fn wait(span: Duration) {
    let _waited = tokio::time::timeout(span, std::future::pending::<()>()).await;
}

/// The `per_mille`th part of a thousand (500 the median, 1000 the most) of `samples`, sorted in
/// place; zero when there are none.
pub(crate) fn percentile(samples: &mut [Duration], per_mille: usize) -> Duration {
    samples.sort_unstable();
    let last = samples.len().saturating_sub(1);
    samples
        .get(last * per_mille / 1000)
        .copied()
        .unwrap_or_default()
}

/// `a / b` as a float, for a report: zero over zero is zero.
#[expect(
    clippy::cast_precision_loss,
    reason = "a report's figure, far below 2^52"
)]
pub(crate) fn ratio(a: u64, b: u64) -> f64 {
    if b == 0 { 0.0 } else { a as f64 / b as f64 }
}
