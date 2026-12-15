//! A device's byte budget (docs/RELAY.md, "Limits"): a token bucket that fills at `per_second`
//! bytes up to `burst`. A frame always passes, since the relay cannot cut one; what it takes past
//! the budget is owed, and the frame's sender is not read again until the debt is paid. The first
//! wait of an episode asks for one notice to the device; the episode ends when the bucket is full
//! again. Time is the relay's clock in milliseconds (LS-CORE-3).

use crate::{Moment, Span};

/// How fast a device may send, and how much at once.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rate {
    /// Bytes a second, more than zero.
    pub per_second: u64,
    /// The most the bucket holds.
    pub burst: u64,
}

/// What a take means for the sender.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pace {
    /// Within budget: read on.
    Pass,
    /// Over budget: read nothing more from the sender for `span`. `notice` is true once an episode.
    Wait {
        /// How long until the debt is paid.
        span: Span,
        /// Whether to tell the device it is throttled.
        notice: bool,
    },
}

/// One device's bucket.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Bucket {
    rate: Rate,
    /// Bytes in the bucket.
    available: u64,
    /// Bytes taken past an empty bucket, not yet paid.
    owed: u64,
    /// When it was last filled.
    at: Moment,
    /// Whether the device was told of this episode.
    noticed: bool,
}

impl Bucket {
    /// A full bucket at `now`.
    #[must_use]
    pub const fn new(rate: Rate, now: Moment) -> Self {
        Self {
            rate,
            available: rate.burst,
            owed: 0,
            at: now,
            noticed: false,
        }
    }

    /// `bytes` sent at `now`.
    pub fn take(&mut self, bytes: u64, now: Moment) -> Pace {
        self.fill(now);
        if self.owed == 0 && self.available >= bytes {
            self.available = self.available.saturating_sub(bytes);
            return Pace::Pass;
        }
        let short = bytes.saturating_sub(self.available);
        self.available = self.available.saturating_sub(bytes);
        self.owed = self.owed.saturating_add(short);
        let notice = !self.noticed;
        self.noticed = true;
        Pace::Wait {
            span: self.time_for(self.owed),
            notice,
        }
    }

    /// Whether the bucket is full at `now`: the device has sent nothing it has not paid for.
    #[must_use]
    pub fn is_full(&self, now: Moment) -> bool {
        let mut later = *self;
        later.fill(now);
        later.owed == 0 && later.available == later.rate.burst
    }

    /// What the time since the last fill earned: the debt first, then the bucket up to `burst`.
    fn fill(&mut self, now: Moment) {
        let earned = self.earned(now.since(self.at));
        self.at = self.at.max(now);
        let paid = earned.min(self.owed);
        self.owed = self.owed.saturating_sub(paid);
        let room = self.rate.burst.saturating_sub(self.available);
        self.available = self
            .available
            .saturating_add(earned.saturating_sub(paid).min(room));
        if self.owed == 0 && self.available == self.rate.burst {
            self.noticed = false;
        }
    }

    /// Bytes earned over `span`.
    fn earned(&self, span: Span) -> u64 {
        let bytes =
            u128::from(span.millis()).saturating_mul(u128::from(self.rate.per_second)) / 1000;
        u64::try_from(bytes).unwrap_or(u64::MAX)
    }

    /// How long until `bytes` are earned, rounded up to the millisecond.
    fn time_for(&self, bytes: u64) -> Span {
        let per_second = u128::from(self.rate.per_second.max(1));
        let millis = u128::from(bytes).saturating_mul(1000).div_ceil(per_second);
        Span::from_millis(u64::try_from(millis).unwrap_or(u64::MAX))
    }
}

#[cfg(test)]
#[path = "bucket_tests.rs"]
mod tests;
