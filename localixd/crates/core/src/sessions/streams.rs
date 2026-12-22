//! Every session's stream under one memory budget: past `total_bytes` the largest stream gives up
//! its oldest updates (and the book they cover) first, a quarter at a time. A stream emptied so
//! keeps its epoch and its count: a client of it is told `expired`, not `restart`.

use std::collections::BTreeMap;

use localixd_contracts::ids::SessionId;
use localixd_contracts::stream::Epoch;
use serde_json::Value;

use super::note::Note;
use super::stream::Stream;

/// How much of a session's stream is kept (S6): per session by count and by bytes as sent, and
/// across every session. A long turn's text, merged into runs, is a few thousand updates; a
/// phone away for minutes comes back inside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Limits {
    /// Updates a session, its book's notes counted.
    pub(crate) updates: usize,
    /// Bytes a session.
    pub(crate) bytes: usize,
    /// Bytes across sessions.
    pub(crate) total_bytes: usize,
}

/// The limits: 20,000 updates or 16 MiB a session, 256 MiB across sessions.
pub(crate) const STREAM_LIMITS: Limits = Limits {
    updates: 20_000,
    bytes: 16 * 1024 * 1024,
    total_bytes: 256 * 1024 * 1024,
};

/// A fresh epoch from two of the run's random numbers: 9 bytes as 12 URL-safe characters
/// (base64url).
pub(crate) fn epoch_of(high: u64, low: u64) -> Epoch {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let bits = (u128::from(high) << 64 | u128::from(low)) & ((1_u128 << 72) - 1);
    let text: String = (0..12)
        .map(|at| {
            let six = usize::try_from((bits >> (66 - 6 * at)) & 63).unwrap_or(0);
            char::from(ALPHABET.get(six).copied().unwrap_or(b'A'))
        })
        .collect();
    Epoch::try_from(text).unwrap_or_else(|_never| fallback_epoch())
}

/// An epoch that always parses; twelve URL-safe characters are one, so it is never used.
fn fallback_epoch() -> Epoch {
    Epoch::try_from("localixd-epoch".to_owned()).unwrap_or_else(|_never| fallback_epoch())
}

/// The most empty stream tombstones retained at once (S6); active sessions and streams holding
/// buffered bytes are never evicted here.
const MAX_EMPTY_STREAMS: usize = 4_096;

/// Every session's stream, by our session id.
#[derive(Debug, Clone)]
pub(crate) struct Streams {
    by_id: BTreeMap<SessionId, Stream>,
    total: usize,
    /// Number of entries in `by_id` currently holding `0` buffered bytes.
    empty: usize,
    limits: Limits,
}

impl Default for Streams {
    fn default() -> Self {
        Self::new(STREAM_LIMITS)
    }
}

impl Streams {
    pub(crate) const fn new(limits: Limits) -> Self {
        Self {
            by_id: BTreeMap::new(),
            total: 0,
            empty: 0,
            limits,
        }
    }

    pub(crate) fn get(&self, id: &SessionId) -> Option<&Stream> {
        self.by_id.get(id)
    }

    /// The bytes every stream keeps.
    pub(crate) const fn total_bytes(&self) -> usize {
        self.total
    }

    /// Makes the session's stream with `epoch` if it has none; returns whether one was inserted.
    pub(crate) fn ensure(&mut self, id: &SessionId, epoch: impl FnOnce() -> Epoch) -> bool {
        if self.by_id.contains_key(id) {
            return false;
        }
        self.by_id
            .insert(id.clone(), Stream::new(epoch(), self.limits, false).of(id));
        self.empty += 1;
        true
    }

    /// A stream for a session made just now: it holds the session's whole history.
    pub(crate) fn born(&mut self, id: &SessionId, epoch: Epoch) {
        self.drop(id);
        self.by_id
            .insert(id.clone(), Stream::new(epoch, self.limits, true).of(id));
        self.empty += 1;
    }

    /// Forgets the session's stream.
    pub(crate) fn drop(&mut self, id: &SessionId) {
        if let Some(stream) = self.by_id.remove(id) {
            if stream.bytes() == 0 {
                self.empty = self.empty.saturating_sub(1);
            }
            self.total -= stream.bytes();
        }
    }

    /// Evicts empty, non-live stream tombstones once idle empty entries pass [`MAX_EMPTY_STREAMS`]
    /// (S6). Amortizes eviction down to `MAX_EMPTY_STREAMS / 2` so steady-state inserts stay O(1).
    pub(crate) fn trim_empty(
        &mut self,
        live_count: usize,
        mut is_live: impl FnMut(&SessionId) -> bool,
    ) {
        let idle_empty = self.empty.saturating_sub(live_count);
        if idle_empty <= MAX_EMPTY_STREAMS {
            return;
        }
        let target_evict = idle_empty.saturating_sub(MAX_EMPTY_STREAMS / 2);
        let victims: Vec<SessionId> = self
            .by_id
            .iter()
            .filter(|(id, stream)| stream.bytes() == 0 && !is_live(id))
            .take(target_evict)
            .map(|(id, _)| id.clone())
            .collect();
        for victim in victims {
            self.drop(&victim);
        }
    }

    /// Numbers and keeps an update; none when the session has no stream (`ensure` first).
    pub(crate) fn push(&mut self, id: &SessionId, note: Value, at: u64) -> Option<Note> {
        self.counted(id, |stream| stream.push(note, at)).flatten()
    }

    /// A change to one stream, its bytes counted in the total, within the budget after.
    pub(crate) fn counted<T>(
        &mut self,
        id: &SessionId,
        change: impl FnOnce(&mut Stream) -> T,
    ) -> Option<T> {
        let stream = self.by_id.get_mut(id)?;
        let before = stream.bytes();
        let result = change(stream);
        let after = stream.bytes();
        match (before == 0, after == 0) {
            (true, false) => self.empty = self.empty.saturating_sub(1),
            (false, true) => self.empty += 1,
            _ => {}
        }
        self.total = (self.total + after).saturating_sub(before);
        if self.total > self.limits.total_bytes {
            self.trim();
        }
        Some(result)
    }

    /// Within the budget again: the largest streams' oldest updates go, a quarter at a time.
    fn trim(&mut self) {
        while self.total > self.limits.total_bytes {
            let Some(largest) = self
                .by_id
                .values_mut()
                .max_by_key(|stream| stream.bytes())
                .filter(|stream| stream.bytes() > 0)
            else {
                return;
            };
            let target = largest.bytes() / 4 * 3;
            let mut progressed = false;
            while largest.bytes() > target {
                let Some(freed) = largest.shed() else { break };
                self.total = self.total.saturating_sub(freed);
                progressed = true;
            }
            if largest.bytes() == 0 {
                self.empty += 1;
            }
            if !progressed {
                return;
            }
        }
    }
}
