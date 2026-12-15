//! The listings searches share: a root's listing is read
//! once for every search asked while it is read and within [`FRESH_MS`] after, so the keystrokes
//! of one query share it; it is read again after that, at use, never on a timer (E5), or at once
//! after a change the daemon made itself ([`Listings::forget`]). At most [`KEPT_ROOTS`] roots are
//! kept, the one used longest ago going first.
//!
//! A warm root (a project some client holds open, [`Listings::warm`]) is read when it becomes
//! warm, before anyone searches, and its listing serves every search for as long as it stays
//! warm, past [`FRESH_MS`]: its folder is watched, and a change there ([`Listings::changed`])
//! drops the listing, read again at the next search. At most [`WARM_ROOTS`] are warm, and a warm
//! root's listing is never the one dropped to make room.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use localixd_contracts::time::Now;

use crate::listing::Listing;

/// How long a root's listing serves the searches after its read began (a person typing).
pub const FRESH_MS: u64 = 10_000;

/// How many roots' listings are kept at once.
pub const KEPT_ROOTS: usize = 8;

/// How many roots are kept warm at once; fewer than [`KEPT_ROOTS`], so a search outside them
/// still has room. A root past it is searched as any other.
pub const WARM_ROOTS: usize = 6;

/// One read of a root's listing: what its answer is matched to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Ticket(u64);

/// What a search does about its root's listing.
#[derive(Debug)]
pub enum Ask {
    /// It is here and fresh: rank it now.
    Ready(Arc<Listing>),
    /// It is being read: wait for [`Listings::listed`] of this ticket.
    Pending(Ticket),
    /// Nothing fresh: read it, and give the answer to [`Listings::listed`] with this ticket.
    Start(Ticket),
}

#[derive(Debug)]
enum Kept {
    Reading(Ticket),
    Ready(Arc<Listing>),
}

/// The kept listings and the searches waiting on reads; `W` is what a waiting search is to the
/// caller (its query, limit and reply).
#[derive(Debug)]
pub struct Listings<W> {
    /// Oldest first; at most [`KEPT_ROOTS`].
    kept: Vec<(String, Now, Kept)>,
    waiting: BTreeMap<Ticket, Vec<W>>,
    tickets: u64,
    /// The warm roots; at most [`WARM_ROOTS`].
    warm: BTreeSet<String>,
}

impl<W> Default for Listings<W> {
    fn default() -> Self {
        Self::new()
    }
}

impl<W> Listings<W> {
    /// No listing kept.
    #[must_use]
    pub fn new() -> Self {
        Self {
            kept: Vec::with_capacity(KEPT_ROOTS.saturating_add(1)),
            waiting: BTreeMap::new(),
            tickets: 0,
            warm: BTreeSet::new(),
        }
    }

    /// What a search of `root` at `now` does; a [`Ask::Pending`] or [`Ask::Start`] search waits
    /// with [`Listings::wait`].
    pub fn ask(&mut self, now: Now, root: &str) -> Ask {
        if let Some(at) = self.kept.iter().position(|(kept, _, _)| kept == root) {
            let (_, began, kept) = &self.kept[at];
            let fresh = now.as_millis().saturating_sub(began.as_millis()) < FRESH_MS;
            if fresh || self.warm.contains(root) {
                return match kept {
                    Kept::Reading(ticket) => Ask::Pending(*ticket),
                    Kept::Ready(listing) => Ask::Ready(Arc::clone(listing)),
                };
            }
            self.kept.remove(at);
        }
        Ask::Start(self.read(now, root))
    }

    /// A read of `root` begun at `now`: kept as being read, the one used longest ago that is not
    /// warm dropped past [`KEPT_ROOTS`].
    fn read(&mut self, now: Now, root: &str) -> Ticket {
        self.tickets = self.tickets.saturating_add(1);
        let ticket = Ticket(self.tickets);
        self.kept
            .push((root.to_owned(), now, Kept::Reading(ticket)));
        if self.kept.len() > KEPT_ROOTS {
            let cold = self
                .kept
                .iter()
                .position(|(kept, _, _)| !self.warm.contains(kept));
            self.kept.remove(cold.unwrap_or(0));
        }
        self.waiting.insert(ticket, Vec::new());
        ticket
    }

    /// `root` (a real path) became warm at `now`: its listing kept while it stays warm. The
    /// ticket of the read to make now, unless one is kept or being read, or [`WARM_ROOTS`] are
    /// warm already; its answer goes to [`Listings::listed`] as a search's does, with no search
    /// waiting on it.
    pub fn warm(&mut self, now: Now, root: &str) -> Option<Ticket> {
        if !self.warm.contains(root) && self.warm.len() >= WARM_ROOTS {
            return None;
        }
        self.warm.insert(root.to_owned());
        let at = self.kept.iter().position(|(kept, _, _)| kept == root);
        if let Some(at) = at {
            let (_, began, kept) = &self.kept[at];
            let fresh = now.as_millis().saturating_sub(began.as_millis()) < FRESH_MS;
            if fresh || matches!(kept, Kept::Reading(_)) {
                return None;
            }
            self.kept.remove(at);
        }
        Some(self.read(now, root))
    }

    /// `root` is warm no more: its listing serves for [`FRESH_MS`] from its read, as any other.
    pub fn cool(&mut self, root: &str) {
        self.warm.remove(root);
    }

    /// Something under `root` changed: its listing is dropped and read again at the next search.
    /// A read in flight still answers the searches waiting on it.
    pub fn changed(&mut self, root: &str) {
        self.kept.retain(|(kept, _, _)| kept != root);
    }

    /// Whether `root` is warm.
    #[must_use]
    pub fn is_warm(&self, root: &str) -> bool {
        self.warm.contains(root)
    }

    /// A search waiting on `ticket`'s read; one for a read already answered is handed back.
    ///
    /// # Errors
    /// The waiter itself when no read of that ticket is running.
    pub fn wait(&mut self, ticket: Ticket, waiter: W) -> Result<(), W> {
        match self.waiting.get_mut(&ticket) {
            Some(waiters) => {
                waiters.push(waiter);
                Ok(())
            }
            None => Err(waiter),
        }
    }

    /// `ticket`'s read answered: the listing, kept for later searches unless its root was read
    /// again, dropped or forgotten meanwhile, and the searches that waited on it.
    pub fn listed(&mut self, ticket: Ticket, listing: Listing) -> (Arc<Listing>, Vec<W>) {
        let listing = Arc::new(listing);
        for (_, _, kept) in &mut self.kept {
            if matches!(kept, Kept::Reading(reading) if *reading == ticket) {
                *kept = Kept::Ready(Arc::clone(&listing));
            }
        }
        (listing, self.waiting.remove(&ticket).unwrap_or_default())
    }

    /// `ticket`'s read failed: nothing kept, and the searches that waited on it.
    pub fn failed(&mut self, ticket: Ticket) -> Vec<W> {
        self.kept
            .retain(|(_, _, kept)| !matches!(kept, Kept::Reading(reading) if *reading == ticket));
        self.waiting.remove(&ticket).unwrap_or_default()
    }

    /// The daemon changed files itself: every root is read again on its next search. Reads in
    /// flight still answer the searches waiting on them.
    pub fn forget(&mut self) {
        self.kept.clear();
    }

    /// How many roots have a listing kept or being read.
    #[must_use]
    pub fn len(&self) -> usize {
        self.kept.len()
    }

    /// Whether no root has one.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.kept.is_empty()
    }
}
