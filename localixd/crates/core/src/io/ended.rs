//! How a process the shell runs for the core ended: a harness's, a terminal's program.

/// How a process ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ended {
    /// Its exit code, when it exited.
    pub code: Option<i32>,
    /// The signal that ended it, when one did.
    pub signal: Option<i32>,
    /// Whether the daemon stopped it.
    pub stopped: bool,
}

impl Ended {
    /// An end nothing is known of: a process that did not start, or could not be waited for.
    pub const UNKNOWN: Self = Self {
        code: None,
        signal: None,
        stopped: false,
    };
    /// A terminal's program ended by its close, which the daemon carried out for a client: no
    /// code or signal is news of it.
    pub(crate) const CLOSED: Self = Self {
        code: None,
        signal: None,
        stopped: true,
    };
}
