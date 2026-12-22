//! The daemon's two clocks: the wall clock, which says when a thing is written down and which day
//! it is, and the monotonic one a task counts its machine's moments on (P1), which no change of
//! the wall clock moves.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use localixd_contracts::time::{Now, Timestamp};
use tokio::time::Instant;

/// The wall clock now, in milliseconds after the Unix epoch.
pub(crate) fn unix_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        })
}

/// The wall clock now as a moment; none past the year 9999.
pub(crate) fn wall() -> Option<Timestamp> {
    Timestamp::from_unix_millis(unix_millis())
}

/// When a task started: its machine's moments are counted from here, on tokio's clock, which a
/// simulation pauses (V2).
#[derive(Debug, Clone, Copy)]
pub(crate) struct Started(Instant);

impl Started {
    /// Started now.
    pub(crate) fn begin() -> Self {
        Self(Instant::now())
    }

    /// The machine's moment now.
    pub(crate) fn now(self) -> Now {
        Now::from_millis(u64::try_from(self.0.elapsed().as_millis()).unwrap_or(u64::MAX))
    }

    /// Waits for the machine's moment `due`, or forever when nothing is due: no timer is armed
    /// then (E5).
    pub(crate) async fn sleep_until(self, due: Option<Now>) {
        match due {
            Some(due) => {
                tokio::time::sleep_until(self.0 + Duration::from_millis(due.as_millis())).await;
            }
            None => std::future::pending().await,
        }
    }
}
