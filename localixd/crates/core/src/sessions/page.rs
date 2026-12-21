//! A session opened with its history in the answer (`replayFrom` `_ai.localix/page`, TERM-161):
//! the client takes the newest part of the history, or what came after its cursor, in
//! `ai.localix/page` on the `session/resume` answer, and every update after the page's cursor
//! follows that answer as a watcher's. The page is cut in one step from the book and the numbered
//! updates after it (a running turn's included), so nothing falls between the page and the live
//! updates and nothing comes twice. While the harness replays the session the page waits here,
//! cut at the replay's end, until the harness answers; history the harness sends after its
//! replay's end is added to it.

use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::MetaKey;
use localixd_contracts::stream::PageFrom;
use serde_json::{Map, Value, json};

use super::Sessions;
use super::book::Bounds;
use super::feed::JoinFrom;
use crate::machine::Caller;
use crate::{ConnId, World};

/// A page cut for the client opening the session, not yet answered.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Page {
    /// The client it is for.
    pub(crate) conn: ConnId,
    /// Whether it replaces what the client held or follows it.
    pub(crate) from: PageFrom,
    /// The updates, as that client is sent them, oldest first.
    pub(crate) updates: Vec<Value>,
    /// The stream's place the page ends at: the live updates are those after it.
    pub(crate) after: u64,
    /// `older` and `complete`, as `ai.localix/history` says them.
    pub(crate) history: Value,
}

impl Sessions {
    /// The newest part of the session's history within `bounds`, with the numbered updates after
    /// the book (a running turn), as `conn` may read them. Nothing kept: an empty page.
    pub(super) fn cut_page(
        &self,
        world: &World,
        id: &SessionId,
        conn: ConnId,
        bounds: Bounds,
    ) -> Page {
        let folder = self.live.get(id).map_or_default(|live| live.cwd.clone());
        let Some(stream) = self.streams.get(id) else {
            return empty(conn, 0);
        };
        let Some(kept) = stream.book() else {
            return Page {
                updates: notes(world, conn, &folder, stream.after(0)),
                ..empty(conn, stream.last())
            };
        };
        let start = kept.history.start_before(kept.history.len(), bounds);
        let mut updates = notes(
            world,
            conn,
            &folder,
            kept.history.notes(start, kept.history.len()),
        );
        updates.extend(notes(world, conn, &folder, stream.after(kept.at)));
        Page {
            conn,
            from: PageFrom::Newest,
            updates,
            after: stream.last(),
            history: super::tail::older_of(stream.epoch(), &kept.history, start, Some(kept.number)),
        }
    }

    /// What came after `seq` of the stream, for a client that held the session up to there.
    pub(super) fn page_after(&self, world: &World, id: &SessionId, conn: ConnId, seq: u64) -> Page {
        let folder = self.live.get(id).map_or_default(|live| live.cwd.clone());
        let Some(stream) = self.streams.get(id) else {
            return empty(conn, seq);
        };
        Page {
            from: PageFrom::After,
            updates: notes(world, conn, &folder, stream.after(seq)),
            ..empty(conn, stream.last())
        }
    }

    /// Answers the client that opened the session with its state and `page`, then makes it a
    /// watcher from the page's end: what came since is sent after the answer, every question
    /// still open put to it.
    pub(super) fn answer_page(
        &mut self,
        world: &mut World,
        id: &SessionId,
        from: Caller,
        page: Page,
    ) {
        let mut state = self.state_for(world, id, from.conn);
        let cursor = self
            .streams
            .get(id)
            .and_then(|stream| stream.cursor(page.after))
            .map(|cursor| cursor.to_string());
        let mut meta = page.history.as_object().cloned().unwrap_or_default();
        meta.insert("from".to_owned(), json!(page.from));
        meta.insert("updates".to_owned(), Value::Array(page.updates));
        meta.insert("cursor".to_owned(), cursor.map_or(Value::Null, Value::from));
        if !state["_meta"].is_object() {
            state["_meta"] = Value::Object(Map::new());
        }
        state["_meta"][MetaKey::Page.as_str()] = Value::Object(meta);
        world.answer(from.conn, from.req, Ok(state));
        let after = JoinFrom::After {
            after: page.after,
            replay_complete: false,
            older: None,
        };
        self.join(world, id, from.conn, &after);
    }

    /// History the harness sent after its replay's end while the page for `conn` waits for the
    /// harness's answer: it goes at the page's end. False when no page waits for `conn`.
    pub(super) fn add_to_page(&mut self, id: &SessionId, conn: ConnId, placed: &Value) -> bool {
        let Some(page) = self
            .live
            .get_mut(id)
            .and_then(|live| live.page.as_mut())
            .filter(|page| page.conn == conn)
        else {
            return false;
        };
        page.updates.push(placed.clone());
        true
    }
}

/// A page of nothing, ending at `after`, that replaces what the client held.
fn empty(conn: ConnId, after: u64) -> Page {
    Page {
        conn,
        from: PageFrom::Newest,
        updates: Vec::new(),
        after,
        history: json!({ "complete": true }),
    }
}

/// Kept updates as `conn` is sent them (its picker narrowed to what its device may use).
fn notes<'a>(
    world: &World,
    conn: ConnId,
    folder: &str,
    kept: impl Iterator<Item = &'a str>,
) -> Vec<Value> {
    kept.filter_map(|json| serde_json::from_str::<Value>(json).ok())
        .map(|note| super::picker::note_for(world, conn, folder, &note))
        .collect()
}
