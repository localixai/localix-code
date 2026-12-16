//! A page's tickets (docs/RELAY.md, "Pages"): a browser's WebSocket cannot carry `Authorization`,
//! so a page asks for a ticket with its bearer and opens one socket with it. The relay keeps only
//! the ticket's SHA-256, with the account, the SHA-256 of the bearer, what it opens and the origin
//! that asked; it lives 30 seconds or to the bearer's end, whichever is first, and is taken out on
//! its first use whatever comes of it. Expired tickets go when the next one is issued: no sweep.

use crate::Sub;
use crate::{DeviceId, Moment, Span};
use alloc::collections::BTreeMap;
use alloc::string::String;

/// The longest a ticket lives, in seconds.
pub const TICKET_SECS: u64 = 30;
/// The most tickets held at once: past it, no ticket is issued until some are used or expire.
pub const TICKETS_MOST: usize = 4096;

/// What a ticket opens.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Purpose {
    /// A stream to this machine, `/v1/connect/<device>`.
    Connect(DeviceId),
    /// The page's enrolment, `/v1/enroll`.
    Enroll,
}

/// The bearer a ticket was issued for: its account, its SHA-256 (the proof is bound to it) and
/// its `exp` in Unix seconds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Bearer {
    /// The account it speaks for.
    pub account: Sub,
    /// SHA-256 of the token.
    pub token_digest: [u8; 32],
    /// Its `exp`.
    pub exp: u64,
    /// Its `gid`: the sign-in it was issued under.
    pub grant: Option<String>,
    /// Its `client_id`: the pages' client it is of.
    pub client: String,
}

/// Why a ticket opens nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TicketRefusal {
    /// Unknown, used or past its life: `401`.
    Unknown,
    /// For another purpose, machine or origin: `403`.
    Mismatch,
}

/// One ticket held.
#[derive(Clone, Debug)]
struct Held {
    bearer: Bearer,
    purpose: Purpose,
    origin: String,
    until: Moment,
}

/// The tickets issued and not yet used, by the SHA-256 of each.
#[derive(Debug, Default)]
pub struct Tickets {
    held: BTreeMap<[u8; 32], Held>,
}

/// How long a ticket for a bearer ending at `exp` lives from `now` (both Unix seconds): at most
/// [`TICKET_SECS`], none when the bearer has ended.
#[must_use]
pub fn ticket_life(exp: u64, now: u64) -> Option<Span> {
    let secs = exp.saturating_sub(now).min(TICKET_SECS);
    (secs > 0).then(|| Span::from_secs(secs))
}

impl Tickets {
    /// Keeps the ticket whose SHA-256 is `digest` for `bearer`, `purpose` and `origin`, living
    /// `life` from `now`; false when [`TICKETS_MOST`] are held even after the expired ones went.
    pub fn issue(
        &mut self,
        digest: [u8; 32],
        (bearer, purpose, origin): (Bearer, Purpose, String),
        now: Moment,
        life: Span,
    ) -> bool {
        self.held.retain(|_, held| !held.until.has_passed(now));
        if self.held.len() >= TICKETS_MOST {
            return false;
        }
        let until = now.after(life);
        let held = Held {
            bearer,
            purpose,
            origin,
            until,
        };
        self.held.insert(digest, held);
        true
    }

    /// The bearer of the ticket whose SHA-256 is `digest`, opening `purpose` from `origin` at
    /// `now`. The ticket is taken out first, so no second use finds it.
    ///
    /// # Errors
    /// `Unknown` when it is not held or has expired, `Mismatch` when it was issued for another
    /// purpose, machine or origin.
    pub fn redeem(
        &mut self,
        digest: &[u8; 32],
        purpose: &Purpose,
        origin: Option<&str>,
        now: Moment,
    ) -> Result<Bearer, TicketRefusal> {
        let held = self.held.remove(digest).ok_or(TicketRefusal::Unknown)?;
        if held.until.has_passed(now) {
            return Err(TicketRefusal::Unknown);
        }
        if held.purpose != *purpose || origin != Some(held.origin.as_str()) {
            return Err(TicketRefusal::Mismatch);
        }
        Ok(held.bearer)
    }

    /// How many tickets are held.
    #[must_use]
    pub fn len(&self) -> usize {
        self.held.len()
    }

    /// Whether none is held.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.held.is_empty()
    }
}

#[cfg(test)]
#[path = "ticket_tests.rs"]
mod tests;
