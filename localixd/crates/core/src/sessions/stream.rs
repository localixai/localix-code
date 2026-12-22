//! One session's stream: its updates as the daemon sends them, numbered `<epoch>:<seq>` from 1, the
//! most recent kept ([`Limits`]), and the book before them (`book.rs`) when it is known. It lives
//! as long as the daemon runs; it is made anew, with a new epoch, only when the session was
//! forgotten. Everything in it is derived from the harness and may be dropped at any time: what is
//! missing is asked of the harness again, never pieced together.

use std::collections::VecDeque;

use localixd_contracts::json::Json;
use localixd_contracts::stream::{Cursor, Epoch, GapReason};
use serde_json::Value;

use super::book::History;
use super::kinds::Kind;
use super::note::Note;
use super::places::{PlaceIds, PlaceState};
use super::streams::Limits;

/// One kept update and its number.
#[derive(Debug, Clone)]
struct Entry {
    seq: u64,
    note: Note,
    /// Whether the book holds it too: the text is one, and the book counts its bytes.
    booked: bool,
}

impl Entry {
    /// The bytes given back with it.
    fn bytes(&self) -> usize {
        if self.booked { 0 } else { self.note.bytes() }
    }
}

/// The book a stream keeps, up to update `at` of the stream; `number` tells one kept history
/// from the next, so a mark into an older one is known to be stale.
#[derive(Debug, Clone)]
pub(crate) struct Kept {
    pub(crate) history: History,
    pub(crate) at: u64,
    pub(crate) number: u64,
}

/// An update numbered and stamped, ready for every watcher.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Numbered {
    pub(crate) note: Note,
    pub(crate) seq: u64,
}

/// One session's stream.
#[derive(Debug, Clone)]
pub(crate) struct Stream {
    epoch: Epoch,
    limits: Limits,
    entries: VecDeque<Entry>,
    next: u64,
    bytes: usize,
    kept: Option<Kept>,
    books: u64,
    ids: PlaceIds,
    live: PlaceState,
    /// A replay under way, recorded to become the book at its end.
    replay: Option<History>,
}

mod replaying;

impl Stream {
    /// A stream of `epoch`; `born` for a session made just now, whose whole history it holds.
    pub(crate) fn new(epoch: Epoch, limits: Limits, born: bool) -> Self {
        let mut stream = Self {
            epoch,
            limits,
            entries: VecDeque::new(),
            next: 1,
            bytes: 0,
            kept: None,
            books: 0,
            ids: PlaceIds::default(),
            live: PlaceState::default(),
            replay: None,
        };
        if born {
            stream.kept = Some(stream.booked(History::default(), 0));
        }
        stream
    }

    fn booked(&mut self, history: History, at: u64) -> Kept {
        self.books += 1;
        Kept {
            history,
            at,
            number: self.books,
        }
    }

    pub(crate) const fn epoch(&self) -> &Epoch {
        &self.epoch
    }

    pub(crate) fn bytes(&self) -> usize {
        self.bytes + self.replay.as_ref().map_or(0, History::bytes)
    }

    /// The book, read only: what a tail and its pages are cut from.
    pub(crate) const fn book(&self) -> Option<&Kept> {
        self.kept.as_ref()
    }

    /// The number of the last update; 0 before any.
    pub(crate) const fn last(&self) -> u64 {
        self.next - 1
    }

    /// The number of the oldest update kept; `last + 1` when none is.
    pub(crate) fn floor(&self) -> u64 {
        self.entries.front().map_or(self.next, |entry| entry.seq)
    }

    /// It holds the session's whole history: the harness's last replay (or nothing, for a
    /// session made here) and every update since, none dropped.
    pub(crate) fn whole(&self) -> bool {
        self.kept
            .as_ref()
            .is_some_and(|kept| kept.history.complete() && self.floor() <= kept.at + 1)
    }

    /// The cursor at `seq`.
    pub(crate) fn cursor(&self, seq: u64) -> Option<Cursor> {
        Cursor::new(self.epoch.clone(), seq)
    }

    /// Numbers an update (a `session/update`'s params), stamps its place, cursor and when it was
    /// first seen (`at`, milliseconds since the Unix epoch), and keeps it; none past the last
    /// number a cursor can say.
    pub(crate) fn push(&mut self, mut note: Value, at: u64) -> Option<Numbered> {
        let seq = self.next;
        let cursor = self.cursor(seq)?;
        self.next += 1;
        self.live.place(&mut self.ids, &mut note);
        let note = Note::numbered(note, &cursor, at);
        self.bytes += note.bytes();
        self.entries.push_back(Entry {
            seq,
            note: note.clone(),
            booked: false,
        });
        self.bound();
        Some(Numbered { note, seq })
    }

    /// Takes the updates after the book into it, as a replay would give them now (what was said
    /// and done, not the turn's states): run when a turn ends, so a tail and its pages are cut
    /// from one history. The updates stay for cursors, their text shared with the book; being
    /// covered, they are the first given up past the limits.
    pub(crate) fn fold(&mut self) {
        if !self.whole() {
            return;
        }
        let last = self.last();
        let Some(kept) = self.kept.as_mut() else {
            return;
        };
        let start = self.entries.partition_point(|entry| entry.seq <= kept.at);
        for entry in self.entries.range_mut(start..) {
            if entry.note.kind().of_history() {
                entry.booked = true;
                kept.history.append(entry.note.clone());
            }
        }
        kept.at = last;
        self.bound();
    }

    /// The book is no longer known to be the harness's (the session opened anew there). What it
    /// shared with the updates kept is theirs alone again.
    pub(crate) fn forget_history(&mut self) {
        let Some(kept) = self.kept.take() else {
            return;
        };
        self.bytes -= kept.history.bytes();
        for entry in &mut self.entries {
            if std::mem::take(&mut entry.booked) {
                self.bytes += entry.note.bytes();
            }
        }
    }

    fn bound(&mut self) {
        while self.over() && self.shed().is_some() {}
    }

    fn over(&self) -> bool {
        let notes = self.kept.as_ref().map_or(0, |kept| kept.history.len());
        self.entries.len() + notes > self.limits.updates || self.bytes > self.limits.bytes
    }

    /// Gives up what matters least; its bytes, none when nothing is left. An update the book
    /// already covers goes first; once only updates after it are left, the book goes (dropping
    /// one of them would leave it incomplete anyway), then the oldest update.
    pub(crate) fn shed(&mut self) -> Option<usize> {
        if let Some(at) = self.kept.as_ref().map(|kept| kept.at)
            && (self.entries.is_empty() || self.floor() > at)
        {
            let bytes = self.kept.as_ref().map_or(0, |kept| kept.history.bytes());
            self.forget_history();
            return Some(bytes);
        }
        if let Some(entry) = self.entries.pop_front() {
            self.bytes -= entry.bytes();
            return Some(entry.bytes());
        }
        let replay = self.replay.take()?;
        let bytes = replay.bytes();
        (bytes > 0).then_some(bytes)
    }

    /// Where a client at `cursor` resumes: after its `seq` when every update since is kept, else
    /// why it cannot (another epoch or a place never reached: `restart`; older than kept:
    /// `expired`).
    pub(crate) fn resume(&self, cursor: &Cursor) -> Result<u64, GapReason> {
        if *cursor.epoch() != self.epoch || cursor.seq() > self.last() {
            return Err(GapReason::Restart);
        }
        if cursor.seq() + 1 < self.floor() {
            return Err(GapReason::Expired);
        }
        Ok(cursor.seq())
    }

    /// The bytes of the texts it holds, weighed one by one, each once however often it is held.
    #[cfg(test)]
    pub(crate) fn weighed(&self) -> usize {
        let book = self.kept.iter().flat_map(|kept| {
            let history = &kept.history;
            history.notes(0, history.len())
        });
        let texts = book.chain(self.entries.iter().map(|entry| &entry.note));
        let held: std::collections::BTreeMap<*const u8, usize> = texts
            .map(|note| (note.json().as_str().as_ptr(), note.bytes()))
            .collect();
        held.values().sum::<usize>() + self.replay.as_ref().map_or(0, History::bytes)
    }

    /// The updates kept after `seq`, oldest first, each as it was sent; of those that say the
    /// whole of a state anew the last alone (ACP v2 session setup, "Replay contents").
    pub(crate) fn after(&self, seq: u64) -> impl Iterator<Item = Sent> + use<> {
        let start = self.entries.partition_point(|entry| entry.seq <= seq);
        let mut said = Vec::new();
        let newest_first: Vec<Sent> = (self.entries.range(start..).rev())
            .filter(|entry| {
                let kind = entry.note.kind();
                if !kind.whole_state() {
                    return true;
                }
                let last = !said.contains(&kind);
                said.push(kind);
                last
            })
            .map(|entry| Sent::live(&entry.note))
            .collect();
        newest_first.into_iter().rev()
    }

    /// The whole history when the stream holds it: the book, then every update since.
    pub(crate) fn whole_history(&self) -> Vec<Sent> {
        let Some(kept) = self.kept.as_ref().filter(|_| self.whole()) else {
            return Vec::new();
        };
        let book = kept.history.told(0, kept.history.len());
        book.chain(self.after(kept.at)).collect()
    }
}

/// An update on its way to a client, and its kind: what decides whether each client is sent the
/// same (`feed::shown`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Sent {
    pub(crate) kind: Kind,
    pub(crate) json: Json,
}

impl Sent {
    /// An update as the live stream sends it.
    pub(crate) fn live(note: &Note) -> Self {
        Self {
            kind: note.kind(),
            json: note.json().clone(),
        }
    }

    /// An update as history tells it.
    pub(crate) fn told(note: &Note) -> Self {
        Self {
            kind: note.kind(),
            json: note.told(),
        }
    }
}
