//! A stream while its harness replays the session: the replay kept aside, then taken as the
//! book or dropped, and history the replay extends.

use serde_json::Value;

use super::{Kept, Note, Recorded, Sent, Stream};

impl Stream {
    /// A replay begins: its updates are placed from the stream's own sequence and recorded.
    pub(crate) fn begin_replay(&mut self) {
        self.replay = Some(Recorded::default());
    }

    /// Records an update of the replay under way, placed; answers it as its peer is sent it.
    pub(crate) fn record(&mut self, mut note: Value) -> Sent {
        let subagents = self.is_subagents(&note);
        let Some(Recorded { history, .. }) = self.replay.as_mut() else {
            return Sent::told(&Note::of(&note));
        };
        history.places.place(&mut self.ids, &mut note);
        let note = Self::whose(Note::of(&note), subagents);
        let sent = Sent::told(&note);
        history.append(note);
        history.bound(self.limits.updates, self.limits.bytes);
        sent
    }

    /// The replay under way ends: kept as the book, in place of any before; one too large to keep
    /// leaves no book.
    pub(crate) fn keep_replay(&mut self) {
        let Some(Recorded { history, trimmed }) = self.replay.take() else {
            return;
        };
        self.forget_history();
        self.live = history.places.clone();
        if history.len() > self.limits.updates || history.bytes() > self.limits.bytes {
            return;
        }
        self.bytes += history.bytes();
        let kept = self.booked(history, self.last());
        self.kept = Some(Kept { trimmed, ..kept });
        self.bound();
    }

    /// A replay given up on: nothing of it is kept.
    pub(crate) fn drop_replay(&mut self) {
        self.replay = None;
        self.owes_end = false;
    }

    /// History the harness sent after its replay's end: placed as the live updates are, and
    /// kept at the end of the book while the stream is whole.
    pub(crate) fn extend_history(&mut self, mut note: Value) -> Sent {
        self.live.place(&mut self.ids, &mut note);
        let note = Note::of(&note);
        let sent = Sent::told(&note);
        if self.unbroken()
            && let Some(kept) = self.kept.as_mut()
        {
            self.bytes += note.bytes();
            kept.history.append(note);
            self.bound();
        }
        sent
    }
}
