//! The clocks: the wall clock behind the `Clock` port, and the relay's own clock, which only goes
//! forward, behind `Ticks`. The binaries take them from here; they are the one place either reads
//! time.

use relay_application::{Clock, Ticks};
use relay_domain::{Moment, Timestamp};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

/// Now, from the operating system.
#[derive(Clone, Copy, Debug, Default)]
pub struct SystemClock;

impl Clock for SystemClock {
    #[expect(
        clippy::disallowed_methods,
        reason = "the clock adapter is the one that reads time"
    )]
    fn now(&self) -> Timestamp {
        let since = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default();
        Timestamp::from_secs(since.as_secs())
    }
}

/// Milliseconds since this clock was made, on the system's monotonic clock.
#[derive(Clone, Copy, Debug)]
pub struct MonotonicTicks {
    start: Instant,
}

impl MonotonicTicks {
    /// A clock that starts now.
    #[must_use]
    #[expect(
        clippy::disallowed_methods,
        reason = "the clock adapter is the one that reads time"
    )]
    pub fn new() -> Self {
        Self {
            start: Instant::now(),
        }
    }
}

impl Default for MonotonicTicks {
    fn default() -> Self {
        Self::new()
    }
}

impl Ticks for MonotonicTicks {
    fn now(&self) -> Moment {
        let millis = self.start.elapsed().as_millis();
        Moment::from_millis(u64::try_from(millis).unwrap_or(u64::MAX))
    }
}
