//! A session (docs/SESSION.md, "A session"): the account, the issuer's session it was signed into,
//! the refresh token sealed, the profile, when it began, was last used and was last profiled. It
//! ends `idle` after its last use or `max` after it began, whichever is first; ended, it is
//! deleted when met.

use crate::{Account, Profile, Seconds, SessionId, Sid, Timestamp};
use alloc::vec::Vec;

/// How long a session lives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Life {
    /// Without a request.
    pub idle: Seconds,
    /// After it began, at the latest.
    pub max: Seconds,
}

/// A session, as the store keeps it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Session {
    /// Its id here.
    pub id: SessionId,
    /// The account.
    pub account: Account,
    /// The issuer's session it was signed into.
    pub sid: Sid,
    /// The refresh token, sealed under the service's key with `id` as associated data.
    pub sealed: Vec<u8>,
    /// The profile as UserInfo last said it.
    pub profile: Profile,
    /// When it began.
    pub began: Timestamp,
    /// When it was last used.
    pub used: Timestamp,
    /// When UserInfo last answered for it.
    pub profiled: Timestamp,
}

impl Session {
    /// When it ends if unused from now on.
    #[must_use]
    pub fn ends(&self, life: Life) -> Timestamp {
        let idle = self.used.after(life.idle);
        let max = self.began.after(life.max);
        if idle < max { idle } else { max }
    }

    /// Whether it is live at `now`.
    #[must_use]
    pub fn is_live(&self, now: Timestamp, life: Life) -> bool {
        !self.ends(life).has_passed(now)
    }

    /// The seconds its cookie has left at `now`.
    #[must_use]
    pub fn left(&self, now: Timestamp, life: Life) -> Seconds {
        now.until(self.ends(life))
    }

    /// Whether the profile kept is older than `every` at `now`.
    #[must_use]
    pub fn profile_is_stale(&self, now: Timestamp, every: Seconds) -> bool {
        self.profiled.after(every).has_passed(now)
    }
}

#[cfg(test)]
#[path = "session_tests.rs"]
mod tests;
