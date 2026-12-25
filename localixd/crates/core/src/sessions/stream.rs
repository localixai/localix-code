//! One session's stream: its updates as the daemon sends them, numbered `<epoch>:<seq>` from 1, the
//! most recent kept ([`Limits`]), and the book before them (`book.rs`) when it is known. It lives
//! as long as the daemon runs; it is made anew, with a new epoch, only when the session was
//! forgotten. Everything in it is derived from the harness and may be dropped at any time: what is
//! missing is asked of the harness again, never pieced together.

use std::collections::VecDeque;

use localixd_contracts::ids::SessionId;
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
    /// Its place in the book, counted from the first note ever, when the book holds it too: the
    /// text is one, and the book counts its bytes.
    booked: Option<usize>,
}

impl Entry {
    /// The bytes given back with it.
    fn bytes(&self) -> usize {
        if self.booked.is_some() {
            0
        } else {
            self.note.bytes()
        }
    }
}

/// The book a stream keeps, up to update `at` of the stream; `number` tells one kept history
/// from the next, so a mark into an older one is known to be stale.
#[derive(Debug, Clone)]
pub(crate) struct Kept {
    pub(crate) history: History,
    pub(crate) at: u64,
    pub(crate) number: u64,
    /// Up to where every turn it covers has ended: past it, of a turn that runs, the updates that
    /// are no history (its state) are told beside the book ([`Stream::rest`]).
    settled: u64,
    /// Its oldest notes went to make room for other sessions, so the harness has more to give.
    trimmed: bool,
}

/// One session's stream.
#[derive(Debug, Clone)]
pub(crate) struct Stream {
    /// The session it is of, by our id: an update that names another is a subagent's.
    chat: Option<String>,
    epoch: Epoch,
    limits: Limits,
    entries: VecDeque<Entry>,
    /// How many of `entries` the book does not hold.
    loose: usize,
    next: u64,
    bytes: usize,
    kept: Option<Kept>,
    /// The last update when the book was last forgotten: what came before it may not be next to
    /// what came after.
    forgotten: u64,
    /// The last update when a turn last ended.
    ended: u64,
    books: u64,
    ids: PlaceIds,
    live: PlaceState,
    /// The turn's state as last said, and its number.
    state: Option<(u64, Note)>,
    /// A replay under way, recorded to become the book at its end.
    pub(crate) replay: Option<Recorded>,
    /// A replay was withdrawn before its end, which its harness may still say.
    pub(crate) owes_end: bool,
}

/// A history as its harness gives it, so far.
#[derive(Debug, Clone, Default)]
pub(crate) struct Recorded {
    history: History,
    /// Its oldest notes went for want of room, so the harness has more to give.
    trimmed: bool,
}

impl Recorded {
    /// Its bytes.
    pub(crate) const fn bytes(&self) -> usize {
        self.history.bytes()
    }

    /// Whether anything of the session's history came yet.
    pub(crate) fn begun(&self) -> bool {
        let mut notes = self.history.notes(0, self.history.len());
        self.trimmed || notes.any(|note| note.kind().of_history())
    }

    /// Gives up what matters least, as [`Stream::shed`] does; its newest part stays, and the
    /// harness is asked again next time for what went.
    pub(crate) fn shed(&mut self) -> Option<usize> {
        let before = self.bytes();
        if self.history.lighten_oldest().is_none() {
            self.trimmed |= self.history.drop_oldest();
        }
        Some(before - self.bytes()).filter(|freed| *freed > 0)
    }
}

mod replaying;
mod shedding;
mod telling;

impl Stream {
    /// A stream of `epoch`; `born` for a session made just now, whose whole history it holds.
    pub(crate) fn new(epoch: Epoch, limits: Limits, born: bool) -> Self {
        let mut stream = Self {
            chat: None,
            epoch,
            limits,
            entries: VecDeque::new(),
            loose: 0,
            next: 1,
            bytes: 0,
            kept: None,
            forgotten: 0,
            ended: 0,
            books: 0,
            ids: PlaceIds::default(),
            live: PlaceState::default(),
            state: None,
            replay: None,
            owes_end: false,
        };
        if born {
            stream.kept = Some(stream.booked(History::default(), 0));
        }
        stream
    }

    /// The same, of the session `id`.
    pub(crate) fn of(self, id: &SessionId) -> Self {
        Self {
            chat: Some(id.as_str().to_owned()),
            ..self
        }
    }

    /// The session it is of.
    pub(crate) fn chat(&self) -> Option<&str> {
        self.chat.as_deref()
    }

    /// Whether `note`, a `session/update`'s params, came on a subagent's own session.
    fn is_subagents(&self, note: &Value) -> bool {
        let of = note["sessionId"].as_str();
        self.chat.is_some() && of.is_some() && of != self.chat()
    }

    /// `note` as the stream keeps it, `subagents` when it came on a subagent's own session.
    fn whose(note: Note, subagents: bool) -> Note {
        if subagents { note.of_subagent() } else { note }
    }

    fn booked(&mut self, history: History, at: u64) -> Kept {
        self.books += 1;
        Kept {
            history,
            at,
            number: self.books,
            settled: at,
            trimmed: false,
        }
    }

    pub(crate) const fn epoch(&self) -> &Epoch {
        &self.epoch
    }

    pub(crate) fn bytes(&self) -> usize {
        self.bytes + self.replay.as_ref().map_or(0, Recorded::bytes)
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

    /// Its book goes on into the updates kept with nothing between dropped: its newest part is
    /// the session's, whether or not the oldest is still held.
    pub(crate) fn unbroken(&self) -> bool {
        (self.kept.as_ref()).is_some_and(|kept| self.floor() <= kept.at + 1)
    }

    /// It is all an opening can be given: a replay would bring nothing older.
    pub(crate) fn newest(&self) -> bool {
        self.unbroken() && self.kept.as_ref().is_some_and(|kept| !kept.trimmed)
    }

    /// The cursor at `seq`.
    pub(crate) fn cursor(&self, seq: u64) -> Option<Cursor> {
        Cursor::new(self.epoch.clone(), seq)
    }

    /// Numbers an update (a `session/update`'s params), stamps its place, cursor and when it was
    /// first seen (`at`, milliseconds since the Unix epoch), and keeps it; none past the last
    /// number a cursor can say.
    pub(crate) fn push(&mut self, mut note: Value, at: u64) -> Option<Note> {
        let seq = self.next;
        let cursor = self.cursor(seq)?;
        self.next += 1;
        self.live.place(&mut self.ids, &mut note);
        let subagents = self.is_subagents(&note);
        let note = Self::whose(Note::numbered(note, &cursor, at), subagents);
        self.bytes += note.bytes();
        if note.kind() == Kind::State {
            self.state = Some((seq, note.clone()));
        }
        self.entries.push_back(Entry {
            seq,
            note: note.clone(),
            booked: None,
        });
        self.loose += 1;
        self.bound();
        Some(note)
    }

    /// Takes the updates after the book into it as a turn ends, so a tail and its pages are cut
    /// from one history.
    pub(crate) fn fold(&mut self) {
        self.ended = self.last();
        self.cover();
        if let Some(kept) = self.kept.as_mut() {
            kept.settled = kept.at;
        }
        self.bound();
    }

    /// Readies its newest part to be cut: what a running turn did so far is taken into the book.
    /// With no book, its harness not asked for the history (`open.rs`), one is made of what was
    /// seen since the last was forgotten: not all of it, so the harness is asked after the turn.
    pub(crate) fn ready_to_cut(&mut self) {
        if self.kept.is_none() && self.last() > 0 {
            let before = self.forgotten.max(self.floor() - 1);
            let seen = self.booked(History::newest_part(), before);
            self.kept = Some(Kept {
                settled: self.ended.max(before),
                trimmed: true,
                ..seen
            });
        }
        self.cover();
    }

    /// Takes the updates after the book into it, as a replay would give them now (what was said
    /// and done, and whose it is; not the turn's states). The updates stay for cursors, their text shared with the
    /// book. A turn that runs is taken so before a page of it is cut, and when room is short.
    pub(crate) fn cover(&mut self) {
        if !self.unbroken() {
            return;
        }
        let last = self.last();
        let Some(kept) = self.kept.as_mut() else {
            return;
        };
        let start = self.entries.partition_point(|entry| entry.seq <= kept.at);
        for entry in self.entries.range_mut(start..) {
            if entry.note.kind().of_book() {
                entry.booked = Some(kept.history.dropped() + kept.history.len());
                self.loose -= 1;
                kept.history.append(entry.note.clone());
            }
        }
        kept.at = last;
    }

    /// The book is no longer known to be the harness's (the session opened anew there). What it
    /// shared with the updates kept is theirs alone again.
    pub(crate) fn forget_history(&mut self) {
        self.forgotten = self.last();
        let Some(kept) = self.kept.take() else {
            return;
        };
        self.bytes -= kept.history.bytes();
        for entry in &mut self.entries {
            if entry.booked.take().is_some() {
                self.bytes += entry.note.bytes();
                self.loose += 1;
            }
        }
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
        held.values().sum::<usize>() + self.replay.as_ref().map_or(0, Recorded::bytes)
    }
}

/// An update on its way to a client, and its kind: what decides whether each client is sent the
/// same (`picker::shown`).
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
