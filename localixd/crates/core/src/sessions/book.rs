//! The book: a session's history as its harness last replayed it, then what its turns added. Each
//! note is an update as JSON, unnumbered, as a replay gives it; the notes that open a turn (a
//! person's message after anything else) are marked as they are written, so the newest turns are
//! found without reading the notes again. Bounded as a stream is (S6): past its limits the oldest
//! notes go, and what is left is only the newest part (`complete` false).
//!
//! Sizes are bytes of the JSON as sent: a character outside ASCII counts as each of its bytes, so a
//! tail of such text holds fewer updates than one of ASCII.

use std::collections::VecDeque;

use localixd_contracts::stream::{MOST_TAIL_TURNS, TAIL_BYTES, TailBounds};

use super::note::Note;
use super::places::PlaceState;
use super::stream::Sent;

/// How much of a history a tail or a page holds, nothing left unsaid.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Bounds {
    /// The most turns.
    pub(crate) turns: usize,
    /// The most bytes.
    pub(crate) bytes: usize,
    /// Its steps are given without their heavy parts, and weighed so.
    pub(crate) light: bool,
}

impl Bounds {
    /// What a client asked for, with the defaults for what it did not say.
    pub(crate) fn of(asked: TailBounds) -> Self {
        let turns = asked
            .turns
            .map_or(MOST_TAIL_TURNS, localixd_contracts::wire::Whole::get);
        let bytes = asked
            .bytes
            .map_or(TAIL_BYTES, localixd_contracts::wire::Whole::get);
        Self {
            turns: usize::try_from(turns).unwrap_or(usize::MAX),
            bytes: usize::try_from(bytes).unwrap_or(usize::MAX),
            light: asked.light.is_some(),
        }
    }
}

/// A history: its notes, the turns they open, and whether it is all of it.
#[derive(Debug, Clone)]
pub(crate) struct History {
    notes: VecDeque<Note>,
    /// The positions of the notes that open a turn, counted from the first note ever written.
    turns: VecDeque<usize>,
    /// How many notes were dropped from the front: positions above are less this.
    dropped: usize,
    bytes: usize,
    /// Every note before this position, counted as `turns` are, is as light as it gets.
    lit: usize,
    complete: bool,
    person_last: bool,
    /// Where its last note stands, so updates kept after it go on from there (`places.rs`).
    pub(crate) places: PlaceState,
}

impl Default for History {
    fn default() -> Self {
        Self {
            notes: VecDeque::new(),
            turns: VecDeque::new(),
            dropped: 0,
            bytes: 0,
            lit: 0,
            complete: true,
            person_last: false,
            places: PlaceState::default(),
        }
    }
}

impl History {
    /// One whose beginning is not here, to be written on from now.
    pub(crate) fn newest_part() -> Self {
        Self {
            complete: false,
            ..Self::default()
        }
    }

    /// How many notes it holds.
    pub(crate) fn len(&self) -> usize {
        self.notes.len()
    }

    /// Their bytes.
    pub(crate) const fn bytes(&self) -> usize {
        self.bytes
    }

    /// Whether it holds the whole history, not only its newest part.
    pub(crate) const fn complete(&self) -> bool {
        self.complete
    }

    /// How many notes were dropped before the first it holds: a mark counts from the first ever.
    pub(crate) const fn dropped(&self) -> usize {
        self.dropped
    }

    /// The place up to which every note is as light as it gets, counted from the first ever.
    pub(crate) const fn lit(&self) -> usize {
        self.lit
    }

    /// The notes from `start` to `end`, oldest first.
    pub(crate) fn notes(&self, start: usize, end: usize) -> impl Iterator<Item = &Note> {
        self.notes.range(start.min(end)..end.min(self.notes.len()))
    }

    /// The same notes on their way to a client, as history tells them.
    pub(crate) fn told(&self, start: usize, end: usize) -> impl Iterator<Item = Sent> {
        self.notes(start, end).map(Sent::told)
    }

    /// Appends a note; a person's message opens a turn after anything else.
    pub(crate) fn append(&mut self, note: Note) {
        let person = note.kind().by_person();
        if person && !self.person_last {
            self.turns.push_back(self.dropped + self.notes.len());
        }
        self.person_last = person;
        self.bytes += note.bytes();
        self.notes.push_back(note);
    }

    /// Leaves the heavy parts out of the oldest step that still has them; the bytes given back,
    /// none when every note is light.
    pub(crate) fn lighten_oldest(&mut self) -> Option<usize> {
        let first = self.lit.max(self.dropped) - self.dropped;
        for (at, note) in self.notes.iter_mut().enumerate().skip(first) {
            self.lit = self.dropped + at + 1;
            let Some(lighter) = note.lighter() else {
                continue;
            };
            let freed = note.bytes().saturating_sub(lighter.bytes());
            if freed == 0 {
                continue;
            }
            *note = lighter;
            self.bytes -= freed;
            return Some(freed);
        }
        None
    }

    /// Drops the oldest note: the history is no longer complete. False when none is left.
    pub(crate) fn drop_oldest(&mut self) -> bool {
        let Some(note) = self.notes.pop_front() else {
            return false;
        };
        self.dropped += 1;
        self.bytes -= note.bytes();
        self.complete = false;
        while self.turns.front().is_some_and(|at| *at < self.dropped) {
            self.turns.pop_front();
        }
        true
    }

    /// Within `updates` notes of at most `bytes`: the oldest steps give up their heavy parts
    /// first, then the oldest notes go.
    pub(crate) fn bound(&mut self, updates: usize, bytes: usize) {
        while self.bytes > bytes && self.lighten_oldest().is_some() {}
        while (self.len() > updates || self.bytes > bytes) && self.drop_oldest() {}
    }

    /// The position (from the oldest held) of turn opening `at`, in the order they were written.
    fn opening(&self, at: usize) -> Option<usize> {
        self.turns.get(at).map(|position| position - self.dropped)
    }

    /// How many turn openings come before note `end`.
    fn openings_before(&self, end: usize) -> usize {
        let end = end + self.dropped;
        self.turns.partition_point(|position| *position < end)
    }

    /// The newest part before note `end` within `bounds`: where it starts, and its notes as a page
    /// gives them, oldest first. It starts at the opening of a turn, as many turns back as the
    /// bounds allow. A turn too large for the bytes alone is cut between two notes (at least one
    /// note is given), so a page always moves back.
    pub(crate) fn newest_before(&self, end: usize, bounds: Bounds) -> (usize, Vec<Note>) {
        let end = end.min(self.len());
        let mut weighed = Vec::new();
        let start = self.start_before(end, bounds, &mut weighed);
        // The walk back may weigh notes of a turn there is no room for.
        weighed.truncate(end - start);
        weighed.reverse();
        (start, weighed)
    }

    /// Where the newest part before note `end` starts; the notes weighed on the way there, newest
    /// first, go into `weighed`.
    fn start_before(&self, end: usize, bounds: Bounds, weighed: &mut Vec<Note>) -> usize {
        let mut bytes = 0_usize;
        let mut turns = 0_usize;
        let mut best: Option<usize> = None;
        let mut opening = self.openings_before(end);
        for (index, note) in self.notes.range(..end).enumerate().rev() {
            let light = bounds.light.then(|| note.lighter()).flatten();
            let note = light.unwrap_or_else(|| note.clone());
            bytes += note.told_bytes();
            weighed.push(note);
            if bytes > bounds.bytes {
                return best.unwrap_or_else(|| (index + 1).min(end.saturating_sub(1)));
            }
            if opening == 0 || self.opening(opening - 1) != Some(index) {
                continue;
            }
            opening -= 1;
            best = Some(index);
            turns += 1;
            if turns >= bounds.turns {
                return index;
            }
        }
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn written(notes: &[(&str, bool)]) -> History {
        let mut history = History::default();
        for (json, person) in notes {
            history.append(Note::sized(json, *person));
        }
        history
    }

    /// Where a page before note `end` starts.
    fn start(history: &History, end: usize, bounds: Bounds) -> usize {
        history.newest_before(end, bounds).0
    }

    const WIDE: Bounds = Bounds {
        turns: 1_000,
        bytes: 1 << 20,
        light: false,
    };

    #[test]
    fn a_turn_opens_at_a_persons_message_after_anything_else() {
        let history = written(&[("1", true), ("2", true), ("3", false), ("4", true)]);
        assert_eq!(history.turns, [0, 3]);
        assert_eq!(start(&history, 4, Bounds { turns: 1, ..WIDE }), 3);
        assert_eq!(start(&history, 3, Bounds { turns: 1, ..WIDE }), 0);
        assert_eq!(start(&history, 4, WIDE), 0);
    }

    #[test]
    fn a_turn_larger_than_the_bytes_is_cut_between_notes_and_a_page_always_moves_back() {
        let history = written(&[("1", true), ("2222", false), ("3333", false)]);
        let tight = Bounds { bytes: 5, ..WIDE };
        assert_eq!(start(&history, 3, tight), 2);
        let tiny = Bounds { bytes: 1, ..WIDE };
        assert_eq!(start(&history, 3, tiny), 2);
        assert_eq!(start(&history, 1, tiny), 0);
    }

    #[test]
    fn dropping_the_oldest_keeps_the_newest_and_says_it_is_not_complete() {
        let mut history = written(&[("11", true), ("22", false), ("33", true), ("44", false)]);
        history.bound(3, usize::MAX);
        assert!(!history.complete());
        assert_eq!(history.len(), 3);
        let oldest = history.notes(0, 1).next().map(|note| note.json().as_str());
        assert_eq!(oldest, Some("22"));
        assert_eq!(start(&history, 3, Bounds { turns: 1, ..WIDE }), 1);
        history.bound(1, usize::MAX);
        assert_eq!(start(&history, 1, WIDE), 0);
        assert_eq!(history.bytes(), 2);
    }
}
