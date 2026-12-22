//! What a stream tells: the updates after a place, what follows the book, and the whole of it.

use super::{Entry, Kind, Note, Sent, Stream};

impl Stream {
    /// The updates kept after `seq`, oldest first, each as it was sent; of those that say the
    /// whole of a state anew the last alone (ACP v2 session setup, "Replay contents").
    pub(crate) fn after(&self, seq: u64) -> impl Iterator<Item = Sent> + use<> {
        let start = self.entries.partition_point(|entry| entry.seq <= seq);
        last_said(self.entries.range(start..))
    }

    /// What the book covers of a turn that runs but does not hold: what went on beside its
    /// history, then its state as it is now. Told after the book, before the updates since.
    pub(crate) fn beside(&self) -> impl Iterator<Item = Sent> + use<> {
        let (settled, at) = (self.kept.as_ref()).map_or((0, 0), |kept| (kept.settled, kept.at));
        let covered = settled + 1..=at;
        let beside = last_said((self.entries.iter()).filter(|entry| {
            covered.contains(&entry.seq)
                && entry.booked.is_none()
                && entry.note.kind() != Kind::State
        }));
        let state = (self.state.as_ref()).filter(|(seq, _)| covered.contains(seq));
        beside.chain(state.map(|(_, note)| Sent::live(note)))
    }

    /// What follows the book: of a turn that runs what is beside it, then every update since.
    pub(crate) fn rest(&self) -> impl Iterator<Item = Sent> + use<> {
        let at = self.kept.as_ref().map_or(0, |kept| kept.at);
        self.beside().chain(self.after(at))
    }

    /// The chat's state as last said, of a turn that ended: nothing else a page holds tells what
    /// the chat keeps running after it.
    pub(crate) fn settled_state(&self) -> Option<Sent> {
        let settled = self.kept.as_ref().map_or(0, |kept| kept.settled);
        let state = self.state.as_ref().filter(|(seq, _)| *seq <= settled);
        state.map(|(_, note)| Sent::told(note))
    }

    /// Every note kept, oldest first, each once: the book's, then the updates it does not cover.
    pub(crate) fn kept_notes(&self) -> impl Iterator<Item = &Note> {
        let (book, at) = match &self.kept {
            Some(kept) => (Some(kept.history.notes(0, kept.history.len())), kept.at),
            None => (None, 0),
        };
        let updates = self.entries.iter().filter(move |entry| entry.seq > at);
        (book.into_iter().flatten()).chain(updates.map(|entry| &entry.note))
    }

    /// The whole history when the stream holds it: the book, then every update since.
    pub(crate) fn whole_history(&self) -> Vec<Sent> {
        let Some(kept) = self.kept.as_ref().filter(|_| self.whole()) else {
            return Vec::new();
        };
        let book = kept.history.told(0, kept.history.len());
        book.chain(self.rest()).collect()
    }
}

/// Kept updates as they were sent, oldest first; of those that say the whole of a state anew the
/// last alone.
fn last_said<'a>(
    kept: impl DoubleEndedIterator<Item = &'a Entry>,
) -> std::iter::Rev<std::vec::IntoIter<Sent>> {
    let mut said = Vec::new();
    let newest_first: Vec<Sent> = kept
        .rev()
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
