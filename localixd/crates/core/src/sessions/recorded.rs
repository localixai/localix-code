//! A history as its harness gives it, replayed by an opening (`replay.rs`) or read back before one
//! (`read_back.rs`): recorded while it comes as the next book. Its client joins the stream at its
//! end, or when the harness answers before ending it; one that takes its history as a page is
//! given that page with the answer.

use localixd_contracts::ids::SessionId;
use localixd_contracts::stream::TailBounds;

use super::Sessions;
use super::book::Bounds;
use super::feed::JoinFrom;
use super::live::{How, Replay, Work};
use super::stream::Stream;
use crate::machine::Caller;
use crate::{ConnId, World};

impl Sessions {
    /// The harness is about to give the session's history, for the client `work` is of: what it
    /// sends of the session until the end of that is recorded as the next book.
    pub(super) fn expect_replay(&mut self, id: &SessionId, work: &Work) {
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let tail = match work {
            Work::Open {
                how: How::Start(tail) | How::After(_, tail),
                ..
            } => *tail,
            Work::Open { how: How::Now, .. }
            | Work::Prompt { .. }
            | Work::Configure { .. }
            | Work::Behind { .. } => None,
        };
        live.trailing = None;
        live.replay = Some(Replay {
            to: work.from().map(|from| from.conn),
            tail,
            page: matches!(work, Work::Open { page: true, .. }),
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
        let book = self.streams.counted(id, Stream::keep_replay).flatten();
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
        if let (Some(bounds), Some(_)) = (tail, book) {
            self.join_book(world, id, conn, Some(bounds));
        } else {
            let after = self.streams.get(id).map_or(0, Stream::last);
            self.join(
                world,
                id,
                conn,
                &JoinFrom::After {
                    after,
                    replay_complete: true,
                    older: None,
                },
            );
        }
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
        let resumed = match how {
            How::After(cursor, _) => self
                .streams
                .get(id)
                .and_then(|stream| stream.resume(cursor).ok()),
            How::Now | How::Start(_) => None,
        };
        let page = match (waiting, resumed) {
            (Some(page), _) => page,
            (None, Some(seq)) => self.page_after(world, id, from.conn, seq),
            (None, None) => {
                let bounds = match how {
                    How::Start(Some(bounds)) | How::After(_, Some(bounds)) => *bounds,
                    How::Now | How::Start(None) | How::After(_, None) => {
                        Bounds::of(TailBounds::default())
                    }
                };
                self.cut_page(world, id, from.conn, bounds)
            }
        };
        self.answer_page(world, id, from, &page);
    }
}
