//! A session opened with its history in the answer (`replayFrom` `_ai.localix/page`, TERM-161):
//! the client takes the newest part of the history, or what came after its cursor, in
//! `ai.localix/page` on the `session/resume` answer, and every update after the page's cursor
//! follows that answer as a watcher's. The page is cut in one step from the book and the numbered
//! updates after it (a running turn's included), so nothing falls between the page and the live
//! updates and nothing comes twice. While the harness replays the session the page waits here,
//! cut at the replay's end, until the harness answers; history the harness sends after its
//! replay's end is added to it.

use localixd_contracts::ids::SessionId;
use localixd_contracts::json::Json;
use localixd_contracts::stream::{Cursor, PageFrom};
use serde::Serialize;
use serde_json::{Map, Value, json};

use super::Sessions;
use super::book::Bounds;
use super::feed::JoinFrom;
use super::kinds::Kind;
use super::note::Note;
use super::picker::shown;
use super::stream::Sent;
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
    pub(crate) updates: Vec<Json>,
    /// The stream's place the page ends at: the live updates are those after it.
    pub(crate) after: u64,
    /// `older` and `complete`, as `ai.localix/history` says them.
    pub(crate) history: Value,
}

/// The answer that opens the session, the page in its `_meta`: the updates go in as the texts
/// they are.
#[derive(Serialize)]
struct Opened<'a> {
    #[serde(flatten)]
    state: &'a Map<String, Value>,
    #[serde(rename = "_meta")]
    meta: OpenedMeta<'a>,
}

#[derive(Serialize)]
struct OpenedMeta<'a> {
    #[serde(flatten)]
    meta: &'a Map<String, Value>,
    /// [`MetaKey::Page`](localixd_contracts::meta::MetaKey::Page), as `PageMeta` has it.
    #[serde(rename = "ai.localix/page")]
    page: Told<'a>,
}

#[derive(Serialize)]
struct Told<'a> {
    #[serde(flatten)]
    history: &'a Value,
    from: PageFrom,
    updates: &'a [Json],
    cursor: Option<Cursor>,
}

impl Sessions {
    /// The newest part of the session's history within `bounds`, a running turn's included, as
    /// `conn` may read them, then the turn's state. It begins with the subagents it is about that
    /// were announced before it, those still at work among them (`announced.rs`), and says what an
    /// idle chat keeps running. Of a history its harness did not give, what was seen of it; with
    /// nothing seen either, an empty page that says it is not the whole. A turn that runs is always
    /// said, so its client knows to ask for the rest once it ended.
    pub(super) fn cut_page(
        &mut self,
        world: &World,
        id: &SessionId,
        conn: ConnId,
        bounds: Bounds,
    ) -> Page {
        // What the turn did so far goes into the book: a page is cut from one history, however
        // long the turn, and the rest is read back page by page.
        self.streams
            .counted(id, super::stream::Stream::ready_to_cut);
        let live = self.live.get(id);
        let folder = live.map_or_default(|live| live.cwd.clone());
        let background = live.is_some_and(|live| live.background > 0);
        let stream = self.streams.get(id);
        let kept = stream.and_then(|stream| Some((stream, stream.book()?)));
        let (mut told, after, history) = match kept {
            Some((stream, kept)) => {
                let end = kept.history.len();
                let (start, newest) = kept.history.newest_before(end, bounds);
                let announced = kept.history.announced(start, end, true);
                let newest = announced.iter().chain(&newest).map(Sent::told);
                let keeps = stream.settled_state().filter(|_| background);
                let told: Vec<Sent> = newest.chain(keeps).chain(stream.rest()).collect();
                let history = super::tail::older_of(stream.epoch(), kept, start);
                (told, stream.last(), history)
            }
            None => (Vec::new(), 0, json!({ "complete": false })),
        };
        if live.is_some_and(|live| live.running) && !says_running(&told) {
            told.push(running(id));
        }
        Page {
            conn,
            from: PageFrom::Newest,
            updates: updates(world, conn, &folder, told.into_iter()),
            after,
            history,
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
            updates: updates(world, conn, &folder, stream.after(seq)),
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
        page: &Page,
    ) {
        let mut state = self.state_for(world, id, from.conn);
        self.queued.say(id, &mut state);
        let mut state = object(state);
        let meta = state.shift_remove("_meta").map_or_default(object);
        let opened = Opened {
            state: &state,
            meta: OpenedMeta {
                meta: &meta,
                page: Told {
                    history: &page.history,
                    from: page.from,
                    updates: &page.updates,
                    cursor: (self.streams.get(id)).and_then(|stream| stream.cursor(page.after)),
                },
            },
        };
        world.answer_with(from.conn, from.req, &opened);
        self.join(world, id, from.conn, &JoinFrom::after(page.after, false));
    }

    /// History the harness sent after its replay's end while the page for `conn` waits for the
    /// harness's answer: it goes at the page's end. False when no page waits for `conn`.
    pub(super) fn add_to_page(
        &mut self,
        world: &World,
        id: &SessionId,
        conn: ConnId,
        placed: &Sent,
    ) -> bool {
        let Some(live) = self.live.get_mut(id) else {
            return false;
        };
        let Some(page) = live.page.as_mut().filter(|page| page.conn == conn) else {
            return false;
        };
        (page.updates).push(shown(world, conn, &live.cwd, placed.clone()));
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

/// Whether the turn's state as last told is one of a turn under way.
fn says_running(told: &[Sent]) -> bool {
    (told.iter().rev())
        .find(|sent| sent.kind == Kind::State)
        .is_some_and(|sent| sent.json.value()["update"]["state"] != "idle")
}

/// The word that a turn runs in the session `id`, for a page with none of the harness's.
fn running(id: &SessionId) -> Sent {
    let update = json!({ "sessionUpdate": "state_update", "state": "running" });
    Sent::told(&Note::of(
        &json!({ "sessionId": id.as_str(), "update": update }),
    ))
}

/// Kept updates as `conn` is sent them (its picker narrowed to what its device may use); the
/// session's options and commands are the answer's own to say, as they are now.
fn updates(
    world: &World,
    conn: ConnId,
    folder: &str,
    kept: impl Iterator<Item = Sent>,
) -> Vec<Json> {
    kept.filter(|sent| !sent.kind.whole_state())
        .map(|sent| shown(world, conn, folder, sent))
        .collect()
}

/// An object's members; none for any other value.
fn object(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(members) => members,
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) | Value::Array(_) => {
            Map::new()
        }
    }
}
