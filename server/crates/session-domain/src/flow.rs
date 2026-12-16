//! A sign-in under way (docs/SESSION.md, "Signing in"): what the service sent the issuer (`state`,
//! `nonce`, the PKCE verifier) and must find again at the callback, where the page was, and
//! whether it was quiet. Kept for `flow` seconds under the digest of its cookie, and taken out by
//! the callback whatever comes of it.

use crate::{ReturnPath, Seconds, Timestamp};
use alloc::string::String;

/// A flow, as the store keeps it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Flow {
    /// The `state` sent: 16 random bytes, base64url.
    pub state: String,
    /// The `nonce` sent: 16 random bytes, base64url.
    pub nonce: String,
    /// The PKCE verifier: 32 random bytes, base64url.
    pub verifier: String,
    /// Where the page was.
    pub back: ReturnPath,
    /// Whether the issuer was asked to show nothing.
    pub quiet: bool,
    /// When it began.
    pub began: Timestamp,
}

impl Flow {
    /// Whether it is still good at `now`, living `life` from its start.
    #[must_use]
    pub fn is_live(&self, now: Timestamp, life: Seconds) -> bool {
        !self.began.after(life).has_passed(now)
    }

    /// Whether `state` is the one sent, compared in time that does not depend on where they differ.
    #[must_use]
    pub fn is_state(&self, state: &str) -> bool {
        let (a, b) = (self.state.as_bytes(), state.as_bytes());
        a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
    }
}

#[cfg(test)]
#[path = "flow_tests.rs"]
mod tests;
