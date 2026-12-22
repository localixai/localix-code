//! What follows a server's end: asked while it runs (its keys changed, an update) or while it stops
//! (a person's Start or Repair), done once it has stopped, and dropped by a Stop.

use std::io;

use super::{Live, Phase};
use crate::update::offer::Choice;

/// What follows a server's end that was asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum After {
    /// Start it again (its keys changed, or a person asked while it stopped).
    Start,
    /// Take every step again.
    Repair,
    /// Bring `choice` in, by a person's tap (`manual`) or on its own, then start again.
    Update {
        /// What is brought in.
        choice: Choice,
        /// Whether a person asked.
        manual: bool,
    },
}

impl Live {
    /// Asks for `then` by a person's tap: true when the server is stopping, and `then` is done once
    /// it has stopped; false when nothing is in the way of doing it now. An error when the server is
    /// being removed.
    pub fn once_stopped(&mut self, then: After) -> io::Result<bool> {
        if self.removed {
            return Err(io::Error::other("the server is being removed"));
        }
        let stopping = self.phase == Phase::Stopping;
        if stopping {
            self.follow_with(then);
        }
        Ok(stopping)
    }

    /// What followed the server's end was done, or was not: a Stop that came meanwhile kept it
    /// from beginning, and only now has the server stopped. What a person asked since that Stop
    /// follows then.
    pub fn followed(&mut self) -> Option<After> {
        let followed = std::mem::take(&mut self.following);
        if followed && self.phase == Phase::Stopping {
            self.rest()
        } else {
            None
        }
    }

    /// `then` follows the end under way in place of what was to follow it; a start gives way to
    /// that, since each of the others ends in a start.
    pub(super) fn follow_with(&mut self, then: After) {
        if then != After::Start || self.then.is_none() {
            self.then = Some(then);
        }
    }

    /// What follows the server's end, for the caller to do and then say so ([`Self::followed`]).
    pub(super) fn next(&mut self) -> Option<After> {
        let then = self.then.take();
        self.following |= then.is_some();
        then
    }
}

#[cfg(test)]
#[path = "after_tests.rs"]
mod tests;
