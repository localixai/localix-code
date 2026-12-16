//! Wall-clock time in whole seconds since the Unix epoch, as tokens, cookies and sessions count
//! it; a span of seconds. Saturating arithmetic: a deadline never wraps.

/// A moment, in seconds since the Unix epoch.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Timestamp(u64);

/// A length of time in seconds.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Seconds(u64);

impl Timestamp {
    /// The moment `secs` seconds after the epoch.
    #[must_use]
    pub const fn from_secs(secs: u64) -> Self {
        Self(secs)
    }

    /// Seconds since the epoch.
    #[must_use]
    pub const fn secs(self) -> u64 {
        self.0
    }

    /// The moment `span` later.
    #[must_use]
    pub const fn after(self, span: Seconds) -> Self {
        Self(self.0.saturating_add(span.0))
    }

    /// How long until `later`; zero when it is not later.
    #[must_use]
    pub const fn until(self, later: Self) -> Seconds {
        Seconds(later.0.saturating_sub(self.0))
    }

    /// Whether a deadline at `self` has come at `now`.
    #[must_use]
    pub fn has_passed(self, now: Self) -> bool {
        now >= self
    }
}

impl Seconds {
    /// `secs` seconds.
    #[must_use]
    pub const fn new(secs: u64) -> Self {
        Self(secs)
    }

    /// The span in seconds.
    #[must_use]
    pub const fn secs(self) -> u64 {
        self.0
    }
}
