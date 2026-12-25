//! A history as its harness gives it, replayed by an opening (`replay.rs`) or read back before one
//! (`read_back.rs`): recorded while it comes as the next book. Its client joins the stream at its
//! end, or when the harness answers before ending it; one that takes its history as a page is
//! given that page with the answer.

use localixd_contracts::ids::SessionId;
use localixd_contracts::stream::TailBounds;

use super::Sessions;
use super::book::Bounds;
use super::feed::JoinFrom;
use super::live::{How, Opened, Replay};
use super::stream::{Sent, Stream};
use crate::machine::Caller;
use crate::{ConnId, World};

impl Sessions {
    /// The harness is about to give the session's history, for the client that `opened` it: what
    /// it sends of the session until the end of that is recorded as the next book.
    pub(super) fn expect_replay(&mut self, id: &SessionId, opened: &Opened) {
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        live.trailing = None;
        live.replay = Some(Replay {
            to: Some(opened.from.conn),
            tail: opened.how.tail(),
            page: opened.page,
        });
        live.replay_joined = false;
        self.streams.counted(id, Stream::begin_replay);
    }

    /// A replay ended: it becomes the book, and its client joins the stream where it is now (a
    /// tail's client is sent the book's newest part first). A client that takes a page joins
    /// when it is answered: its page is cut now and waits for the harness's answer.
    pub(super) fn end_replay(
        &mut self,
        world: &mut World,
        id: &SessionId,
        conn: ConnId,
        tail: Option<Bounds>,
        page: bool,
    ) {
        self.flush(world, id);
        self.streams.counted(id, Stream::keep_replay);
        if let Some(live) = self.live.get_mut(id) {
            live.trailing = if live.busy() { None } else { Some(conn) };
            live.replay_joined = true;
        }
        if page {
            let cut = self.cut_page(
                world,
                id,
                conn,
                tail.unwrap_or(Bounds::of(TailBounds::default())),
            );
            if let Some(live) = self.live.get_mut(id) {
                live.page = Some(cut);
            }
            return;
        }
        if tail.is_some() {
            self.join_book(world, id, conn, tail);
        } else {
            let last = self.streams.get(id).map_or(0, Stream::last);
            self.join(world, id, conn, &JoinFrom::after(last, true));
        }
    }

    /// Joins a client with the book, whole or its tail, then the stream's updates after it.
    pub(super) fn join_book(
        &mut self,
        world: &mut World,
        id: &SessionId,
        conn: ConnId,
        tail: Option<Bounds>,
    ) {
        let Some(bounds) = tail else {
            return self.join(world, id, conn, &JoinFrom::Whole);
        };
        if !self.covered(world, id, conn) {
            return;
        }
        if bounds.light
            || self
                .streams
                .get(id)
                .is_some_and(|kept| kept.book().is_none())
        {
            // What a running turn did so far is history to this client, and light as the rest.
            self.streams.counted(id, Stream::ready_to_cut);
        }
        let Some(stream) = self.streams.get(id) else {
            return;
        };
        let Some(kept) = stream.book() else {
            let last = stream.last();
            return self.join(world, id, conn, &JoinFrom::after(last, true));
        };
        let (start, newest) = kept.history.newest_before(kept.history.len(), bounds);
        let newest = newest.iter().map(Sent::told);
        let notes: Vec<Sent> = newest.chain(stream.beside()).collect();
        let older = super::tail::older_of(stream.epoch(), kept, start);
        let after = kept.at;
        let folder = self.live.get(id).map_or_default(|live| live.cwd.clone());
        for note in notes {
            super::feed::send(world, conn, &folder, note);
        }
        self.join(
            world,
            id,
            conn,
            &JoinFrom::After {
                after,
                replay_complete: true,
                older: Some(older),
            },
        );
    }

    /// The opening of a client that takes its history as a page is answered: with the page cut
    /// at the replay's end, or, with no replay, what came after its cursor or the book's newest
    /// part.
    pub(super) fn answer_opened_page(
        &mut self,
        world: &mut World,
        id: &SessionId,
        from: Caller,
        how: &How,
    ) {
        let waiting = self
            .live
            .get_mut(id)
            .and_then(|live| live.page.take())
            .filter(|page| page.conn == from.conn);
        let page = match (waiting, self.resumed_at(id, how)) {
            (Some(page), _) => page,
            (None, Some(seq)) => self.page_after(world, id, from.conn, seq),
            (None, None) => {
                let bounds = how.tail().unwrap_or(Bounds::of(TailBounds::default()));
                self.cut_page(world, id, from.conn, bounds)
            }
        };
        self.answer_page(world, id, from, &page);
    }
}
