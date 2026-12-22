//! What a stream gives up when room is short (S6): the heavy parts of its oldest steps first, then
//! the oldest it holds, so what was said is held longest. What the book and the updates share is
//! one text, let go of by both together.

use super::{Entry, Stream};

/// How many updates the book already covers stay for cursors, at most, once room is short.
const COVERED: usize = 4_096;

impl Stream {
    /// Within its limits again.
    pub(super) fn bound(&mut self) {
        loop {
            let notes = self.kept.as_ref().map_or(0, |kept| kept.history.len());
            let freed = if self.bytes > self.limits.bytes {
                self.lighten().or_else(|| self.drop_oldest())
            } else if self.loose + notes > self.limits.updates {
                self.drop_oldest()
            } else {
                None
            };
            if freed.is_none() {
                return;
            }
        }
    }

    /// Gives up what matters least, for other sessions' sake; its bytes, none when nothing is
    /// left.
    pub(crate) fn shed(&mut self) -> Option<usize> {
        self.lighten().or_else(|| {
            let freed = self.drop_oldest();
            if let Some(kept) = self.kept.as_mut() {
                kept.trimmed |= !kept.history.complete();
            }
            freed
        })
    }

    /// Leaves the heavy parts out of the oldest step that has them (`light.rs`), whichever turn it
    /// is of; none when every step is light. What was said is held longest.
    fn lighten(&mut self) -> Option<usize> {
        self.cover();
        let before = self.bytes;
        let history = &mut self.kept.as_mut()?.history;
        self.bytes -= history.lighten_oldest()?;
        let lit = history.lit();
        self.uncover(lit);
        Some(before - self.bytes)
    }

    /// Drops the oldest it holds: an update that is no history before the book's note of its age,
    /// and one of the book's with its note. With no book, or one the updates do not go on from,
    /// the oldest update goes; then the replay under way.
    fn drop_oldest(&mut self) -> Option<usize> {
        self.cover();
        let before = self.bytes;
        let covered = (self.kept.as_ref()).map_or(0, |kept| {
            self.entries.partition_point(|entry| entry.seq <= kept.at)
        });
        let first = self
            .entries
            .front()
            .is_some_and(|entry| entry.booked.is_none());
        if (first || covered > COVERED) && self.pop() {
            return Some(before - self.bytes);
        }
        if let Some(kept) = self.kept.as_mut() {
            let held = kept.history.bytes();
            if kept.history.drop_oldest() {
                self.bytes -= held - kept.history.bytes();
                let dropped = kept.history.dropped();
                self.uncover(dropped);
                return Some(before - self.bytes);
            }
            // An empty book is none the updates could go on from.
            self.kept = None;
        }
        let replay = self.replay.take()?.bytes();
        (replay > 0).then_some(replay)
    }

    /// Lets go of the updates up to the last whose note stands before `place` in the book: the
    /// text is no longer one with the book's.
    fn uncover(&mut self, place: usize) {
        let gone = |entry: &Entry| entry.booked.is_some_and(|at| at < place);
        while self
            .entries
            .iter()
            .find(|entry| entry.booked.is_some())
            .is_some_and(gone)
        {
            self.pop();
        }
    }

    /// Lets the oldest update go; false when there is none.
    fn pop(&mut self) -> bool {
        let Some(entry) = self.entries.pop_front() else {
            return false;
        };
        self.bytes -= entry.bytes();
        self.loose -= usize::from(entry.booked.is_none());
        true
    }
}
