//! The relay's access token (`docs/link.md`, "Admission"): a second access token of the same
//! sign-in, asked by a refresh that names the relay as its `resource` (RFC 8707), so its `aud` is
//! the relay and no other service would take it. It lives in memory beside the account's own and
//! is renewed 60 s before it ends, by its own due moment (E5).
//!
//! The two refreshes spend one refresh token, which the issuer may rotate: one is in flight at a
//! time, so neither ever sends a token the other's answer replaced. A refresh the issuer refuses
//! (`invalid_grant`) is the sign-in's end, as the account's own is; any other failure is retried
//! after 5 s, doubling to 300 s. A token the relay refused is renewed at once (`relay_refused`),
//! so a link never dials again with one the relay will not take. A sign-out or a needed login
//! drops it with the session.

use localixd_contracts::time::Now;

use crate::machine::{Account, State};
use crate::renewal::{Renewal, Token};
use crate::secrets::Secret;

/// The relay's token of a kept sign-in.
#[derive(Debug)]
pub(crate) struct Relay {
    /// The relay's address, the token's `resource`.
    pub(crate) origin: String,
    pub(crate) renewal: Renewal,
}

impl Relay {
    /// A relay token for `origin`, asked first at `now`.
    pub(crate) const fn new(origin: String, now: Now) -> Self {
        Self {
            origin,
            renewal: Renewal::due(now),
        }
    }
}

impl Account {
    /// The relay refused `token`: when it is the one held and no refresh is in flight, the next
    /// refresh is now, whatever the token's own end said (a machine asleep past it). A word about
    /// a token already replaced changes nothing, so one refusal asks one refresh (E5).
    pub(crate) fn relay_refused(&mut self, now: Now, token: &Secret) {
        self.with_renewal(Token::Relay, |renewal| {
            if renewal.token.as_ref() == Some(token) {
                renewal.pull(now);
            }
        });
    }

    /// The relay's access token while signed in and once one is held: what the link and the
    /// relay's client carry. Never logged (S7).
    #[must_use]
    pub fn relay_token(&self) -> Option<&Secret> {
        match &self.state {
            State::In(session) => session.relay.as_ref()?.renewal.token.as_ref(),
            State::Out { .. } => None,
        }
    }
}
