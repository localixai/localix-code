//! When a socket is due a ping, and when it has been silent too long (docs/RELAY.md,
//! "Liveness"). The relay pings every `ping` and counts any frame it receives, a pong included,
//! as heard; with nothing heard for `silence` it ends the socket `1001`. The rule names its next
//! due moment, so the adapter arms one timer for it and never asks on a period (LS-EVT-1).

use crate::{Moment, Span};

/// How often the relay pings, and how long a silence ends a socket.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timing {
    /// Between two pings.
    pub ping: Span,
    /// With nothing heard for this long, the socket is gone.
    pub silence: Span,
}

/// What is due on a socket.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Due {
    /// Send a ping now.
    Ping,
    /// Nothing heard for the silence limit: close it.
    Silent,
}

/// One socket's liveness.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Liveness {
    timing: Timing,
    heard: Moment,
    pinged: Moment,
}

impl Liveness {
    /// A socket that opened at `now`: heard and pinged then.
    #[must_use]
    pub const fn new(timing: Timing, now: Moment) -> Self {
        Self {
            timing,
            heard: now,
            pinged: now,
        }
    }

    /// A frame came at `now`.
    pub const fn heard(&mut self, now: Moment) {
        self.heard = now;
    }

    /// The moment the next thing is due.
    #[must_use]
    pub fn next_due(&self) -> Moment {
        self.pinged
            .after(self.timing.ping)
            .min(self.heard.after(self.timing.silence))
    }

    /// What is due at `now`, if anything; a ping it names counts as sent.
    pub fn due(&mut self, now: Moment) -> Option<Due> {
        if self.heard.after(self.timing.silence).has_passed(now) {
            return Some(Due::Silent);
        }
        if self.pinged.after(self.timing.ping).has_passed(now) {
            self.pinged = now;
            return Some(Due::Ping);
        }
        None
    }
}

#[cfg(test)]
#[path = "liveness_tests.rs"]
mod tests;
