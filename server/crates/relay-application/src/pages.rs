//! What the relay keeps for pages (docs/RELAY.md, "Pages"): the origins it serves, each for one
//! pages' client, and the
//! tickets a page opens its sockets with, behind one lock, judged at the relay's own clock. A
//! ticket is 32 fresh random bytes; the relay keeps only their SHA-256, with the bearer's account,
//! digest and end, what it opens and the origin that asked.

use crate::gate::Admitted;
use crate::ports::{Entropy, Ticks};
use relay_domain::{Bearer, Crypto, Purpose, TicketRefusal, Tickets, ticket_life};
use std::sync::{Arc, Mutex, PoisonError};

/// Why no ticket is issued.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoTicket {
    /// The bearer has ended: `401`.
    Ended,
    /// Too many tickets are held now: `503`.
    Full,
}

/// The pages' origins, by client, and tickets.
pub struct Pages {
    origins: Vec<(String, String)>,
    tickets: Mutex<Tickets>,
    ticks: Arc<dyn Ticks>,
    entropy: Arc<dyn Entropy>,
    crypto: Arc<dyn Crypto>,
}

impl Pages {
    /// Serving pages of `origins`, each a client and an origin served for it (none: no page is
    /// served), over the relay's clock, randomness and digest.
    #[must_use]
    pub fn new(
        origins: Vec<(String, String)>,
        ticks: Arc<dyn Ticks>,
        entropy: Arc<dyn Entropy>,
        crypto: Arc<dyn Crypto>,
    ) -> Self {
        Self {
            origins,
            tickets: Mutex::default(),
            ticks,
            entropy,
            crypto,
        }
    }

    /// Whether a page of `origin` is served, for any client: exactly one of the origins configured.
    #[must_use]
    pub fn serves(&self, origin: &str) -> bool {
        self.origins.iter().any(|(_, o)| o == origin)
    }

    /// Whether `origin` is served for the pages' client `client`.
    #[must_use]
    pub fn serves_for(&self, client: &str, origin: &str) -> bool {
        self.origins.iter().any(|(c, o)| c == client && o == origin)
    }

    /// A ticket for the page admitted as `admitted`, opening `purpose`, asked from `origin`, at
    /// `unix_now`: its 32 bytes and the seconds it lives.
    ///
    /// # Errors
    /// `Ended` when the bearer has ended, `Full` when too many tickets are held.
    pub fn issue(
        &self,
        admitted: &Admitted,
        purpose: Purpose,
        origin: &str,
        unix_now: u64,
    ) -> Result<([u8; 32], u64), NoTicket> {
        let life = ticket_life(admitted.exp, unix_now).ok_or(NoTicket::Ended)?;
        let ticket = self.entropy.bytes();
        let bearer = Bearer {
            account: admitted.account.clone(),
            token_digest: admitted.token_digest,
            exp: admitted.exp,
            grant: admitted.grant.clone(),
            client: admitted.client.clone(),
        };
        let what = (bearer, purpose, origin.to_owned());
        let digest = self.crypto.sha256(&ticket);
        let kept = self.lock().issue(digest, what, self.ticks.now(), life);
        if kept {
            Ok((ticket, life.millis() / 1000))
        } else {
            Err(NoTicket::Full)
        }
    }

    /// The page the ticket `ticket` was issued for, as its bearer was admitted, when it opens
    /// `purpose` from `origin`; the ticket is spent whatever comes of it.
    ///
    /// # Errors
    /// `Unknown` (401) or `Mismatch` (403).
    pub fn redeem(
        &self,
        ticket: &[u8; 32],
        purpose: &Purpose,
        origin: Option<&str>,
    ) -> Result<Admitted, TicketRefusal> {
        let digest = self.crypto.sha256(ticket);
        let now = self.ticks.now();
        let bearer = self.lock().redeem(&digest, purpose, origin, now)?;
        Ok(Admitted {
            account: bearer.account,
            token_digest: bearer.token_digest,
            exp: bearer.exp,
            client: bearer.client,
            grant: bearer.grant,
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Tickets> {
        self.tickets.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
#[path = "pages_tests.rs"]
mod tests;
