//! One access token's renewal: the account's own (`session.rs`) and the relay's (`relay.rs`) are
//! both renewed 60 s before they end, at their own due moment (E5), and tried again after 5 s,
//! doubling to 300 s, when the network or the issuer fails.

use std::time::Duration;

use localixd_contracts::time::Now;

use crate::io::HttpId;
use crate::oidc::Tokens;
use crate::secrets::Secret;

/// How long before the access token ends it is refreshed.
const EARLY_MS: u64 = 60_000;

/// Minimum delay before renewing a freshly issued access token (guards against zero/tiny
/// `expires_in` triggering a tight refresh loop, S6).
const MIN_REFRESH_MS: u64 = 10_000;

/// How long an access token lasts when the issuer does not say.
const UNSAID_MS: u64 = 3_600_000;

/// The first wait after a refresh failed for the network or the issuer's own trouble; it
/// doubles up to [`RETRY_MOST_MS`].
const RETRY_FIRST_MS: u64 = 5_000;
const RETRY_MOST_MS: u64 = 300_000;

/// Where a refresh stands.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Refresh {
    /// Due at that moment.
    At(Now),
    /// Reading the discovery document first.
    Discovering(HttpId),
    /// Asked.
    Asking(HttpId),
}

/// Which access token of the sign-in a refresh is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Token {
    /// The account's own.
    Own,
    /// The relay's (`relay.rs`).
    Relay,
}

/// An access token of the sign-in and its renewal: each of the two has its own due moment and
/// its own count of failures.
#[derive(Debug)]
pub(crate) struct Renewal {
    /// The token, once one is held.
    pub(crate) token: Option<Secret>,
    pub(crate) step: Refresh,
    /// Wall-clock deadline (Unix ms) when the token should be renewed, so system sleep past
    /// expiry triggers an immediate refresh on wake even though monotonic `Now` paused.
    wall_ms: Option<u64>,
    failures: u32,
}

impl Renewal {
    /// No token yet, one asked at `now`.
    pub(crate) const fn due(now: Now) -> Self {
        Self {
            token: None,
            step: Refresh::At(now),
            wall_ms: None,
            failures: 0,
        }
    }

    /// Pulls a scheduled renewal forward to `now`; one in flight goes on as it is.
    pub(crate) const fn pull(&mut self, now: Now) {
        if matches!(self.step, Refresh::At(_)) {
            self.step = Refresh::At(now);
            self.wall_ms = None;
        }
    }

    /// Pulls it forward when the wall clock has jumped past its deadline (for example after
    /// system sleep while monotonic `Now` paused).
    pub(crate) fn sync_wall(&mut self, now: Now, wall_ms: u64) {
        if self.wall_ms.is_some_and(|due| wall_ms >= due) {
            self.pull(now);
        }
    }

    pub(crate) fn waits(&self, id: HttpId) -> bool {
        matches!(self.step, Refresh::Discovering(waits) | Refresh::Asking(waits) if waits == id)
    }

    /// The issuer gave `tokens` at `now`, `wall_ms` by the wall clock.
    pub(crate) fn renewed(&mut self, tokens: &Tokens, now: Now, wall_ms: u64) {
        let delay = refresh_delay(tokens);
        let delay_ms = u64::try_from(delay.as_millis()).unwrap_or(u64::MAX);
        *self = Self {
            token: Some(tokens.access.clone()),
            step: Refresh::At(now.after(delay)),
            wall_ms: Some(wall_ms.saturating_add(delay_ms)),
            failures: 0,
        };
    }

    /// The refresh failed: tried again after 5 s, doubling to 300 s, the token held kept.
    pub(crate) fn failed(&mut self, now: Now) {
        self.step = Refresh::At(now.after(retry_after(self.failures)));
        self.wall_ms = None;
        self.failures = self.failures.saturating_add(1);
    }
}

/// How long a refresh waits again after `failures` failed ones: 5 s, doubling to 300 s.
fn retry_after(failures: u32) -> Duration {
    let wait = RETRY_FIRST_MS
        .saturating_mul(1 << failures.min(6))
        .min(RETRY_MOST_MS);
    Duration::from_millis(wait)
}

/// How long after issue an access token of `tokens` is renewed.
fn refresh_delay(tokens: &Tokens) -> Duration {
    let lasts = tokens
        .expires_in
        .map_or(UNSAID_MS, |seconds| seconds.saturating_mul(1000));
    Duration::from_millis(lasts.saturating_sub(EARLY_MS).max(MIN_REFRESH_MS))
}
