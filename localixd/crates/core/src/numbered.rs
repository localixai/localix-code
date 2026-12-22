//! A numbered log a client catches up from: `<epoch>:<seq>`, the epoch random per daemon run, `seq`
//! counting every item since it started, the latest [`CHANGES_KEPT`] kept in memory. A cursor is a
//! place in it: what came after one is given while what is kept covers it, and one of another run,
//! ahead of this one or older than is kept is lost. The session list's changes (`index/changes.rs`)
//! and the work's (`work/log.rs`) are each one of these.

use std::collections::VecDeque;

use localixd_contracts::stream::{Cursor, Epoch};

/// How many of the latest changes are kept for a client that comes back (`since`).
pub const CHANGES_KEPT: usize = 1_000;

/// The numbered items of one run.
#[derive(Debug, Clone)]
pub(crate) struct Numbered<T> {
    epoch: Epoch,
    last: u64,
    kept: VecDeque<(u64, T)>,
}

impl<T> Numbered<T> {
    /// Nothing yet, in the run `epoch`.
    pub(crate) fn new(epoch: Epoch) -> Self {
        Self {
            epoch,
            last: 0,
            kept: VecDeque::with_capacity(64),
        }
    }

    /// The number last taken: 0 before the first.
    pub(crate) const fn last(&self) -> u64 {
        self.last
    }

    /// The log's place now; past [`Cursor::MOST_SEQ`] items (never in one run) it stays there.
    pub(crate) fn cursor(&self) -> Cursor {
        let at = |seq| Cursor::new(self.epoch.clone(), seq);
        at(self.last.min(Cursor::MOST_SEQ))
            .or_else(|| at(0))
            .unwrap_or_else(|| self.cursor())
    }

    /// Takes the next number, for an item that carries its own cursor; [`Self::keep`] follows.
    pub(crate) fn number(&mut self) -> Cursor {
        self.last = self.last.saturating_add(1);
        self.cursor()
    }

    /// Keeps `item` under the number last taken.
    pub(crate) fn keep(&mut self, item: T) {
        self.kept.push_back((self.last, item));
        if self.kept.len() > CHANGES_KEPT {
            self.kept.pop_front();
        }
    }

    /// What was kept after `cursor`, the newest first; none when the cursor is lost.
    pub(crate) fn after(&self, cursor: &Cursor) -> Option<impl Iterator<Item = &T>> {
        let seq = cursor.seq();
        let oldest = (self.kept.front()).map_or(self.last.saturating_add(1), |(at, _)| *at);
        let lost =
            cursor.epoch() != &self.epoch || seq > self.last || seq.saturating_add(1) < oldest;
        let missed = self.kept.iter().rev().take_while(move |(at, _)| *at > seq);
        (!lost).then(|| missed.map(|(_, item)| item))
    }
}
