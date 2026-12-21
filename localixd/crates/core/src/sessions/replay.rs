//! A session opened again in its harness: `session/resume`, with its history replayed to the client
//! that asked alone when it asked for history; the replay is recorded as the next book, and its
//! client joins the stream at the replay's end, or when the harness answers before ending it.

use localixd_contracts::acp::{Error, ErrorCode};
use localixd_contracts::ids::SessionId;
use localixd_contracts::stream::TailBounds;
use serde_json::{Value, json};

use super::book::Bounds;
use super::feed::JoinFrom;
use super::live::{How, Replay, Work};
use super::{Sessions, Wait, Waiting};
use crate::machine::{self, Caller};
use crate::{ConnId, World};

impl Sessions {
    pub(super) fn reopen(&mut self, world: &mut World, id: &SessionId, work: Work, replay: bool) {
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let (cwd, mcp) = match &work {
            Work::Open { cwd, mcp, .. } => (cwd.clone(), mcp.clone()),
            Work::Prompt { .. } => (live.cwd.clone(), json!([])),
        };
        let kept = if live.open {
            live.mcp_servers.clone().or_else(|| live.made_mcp.clone())
        } else {
            None
        };
        let mcp = kept.unwrap_or(mcp);
        if !live.open {
            self.streams
                .counted(id, super::stream::Stream::forget_history);
        }
        let chat = super::bridge::Chat::Session(id.clone());
        let servers = self.bridge.servers(world.mcp_bridge(), &chat, &mcp);
        let mut request =
            json!({ "sessionId": live.harness_session, "cwd": cwd, "mcpServers": servers });
        if replay {
            request["replayFrom"] = json!({ "type": "start" });
            let tail = match &work {
                Work::Open {
                    how: How::Start(tail) | How::After(_, tail),
                    ..
                } => *tail,
                Work::Open { how: How::Now, .. } | Work::Prompt { .. } => None,
            };
            live.trailing = None;
            live.replay = Some(Replay {
                to: Some(work.from().conn),
                tail,
                page: matches!(work, Work::Open { page: true, .. }),
            });
            live.replay_joined = false;
            self.streams
                .counted(id, super::stream::Stream::begin_replay);
        }
        live.mcp_servers = Some(mcp);
        live.opening = true;
        live.queue.push_front(work);
        let harness = live.harness.clone();
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Resumed {
            id: id.clone(),
            replay,
        }));
        match world.ask_harness(&harness, "session/resume", request, waiting) {
            Ok(ask) => self.arm_open(world, id, ask, replay),
            Err(error) => self.resumed(world, id, replay, Err(error)),
        }
    }

    /// The harness answered the resume: the session is open and the work it was for goes on. A
    /// refusal of a session its harness never kept makes it anew there (`remade.rs`); of one it
    /// keeps, it is the answer, a session not found said with the daemon's id.
    pub(super) fn resumed(
        &mut self,
        world: &mut World,
        id: &SessionId,
        replay: bool,
        result: Result<Value, Error>,
    ) {
        self.disarm_open(world, id);
        match result {
            Ok(answer) => self.opened_with(world, id, replay, &answer),
            Err(_) if self.live.get(id).is_some_and(|live| !live.kept) => {
                self.remake(world, id, replay);
            }
            Err(error) if error.code == ErrorCode::ResourceNotFound => {
                let error = Error::session_not_found(id.as_str().to_owned());
                self.not_opened(world, id, replay, error);
            }
            Err(error) => self.not_opened(world, id, replay, error),
        }
    }

    /// The session could not be opened: what waited for the opening is answered `error`.
    pub(super) fn not_opened(
        &mut self,
        world: &mut World,
        id: &SessionId,
        replay: bool,
        error: Error,
    ) {
        self.disarm_open(world, id);
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        live.opening = false;
        live.page = None;
        let work = live.queue.pop_front();
        if replay {
            live.replay = None;
            self.streams.counted(id, super::stream::Stream::drop_replay);
        }
        if let Some(work) = work {
            self.fail_work(world, id, &work, error);
        }
        self.pump(world, id);
        if self
            .live
            .get(id)
            .is_some_and(|live| live.unneeded() && live.queue.is_empty() && !live.open)
        {
            self.live.remove(id);
        }
    }

    /// The session is open in its harness with `answer`'s options and commands: what waited for
    /// the opening goes on.
    pub(super) fn opened_with(
        &mut self,
        world: &mut World,
        id: &SessionId,
        replay: bool,
        answer: &Value,
    ) {
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        live.opening = false;
        let work = live.queue.pop_front();
        if replay {
            live.replay = None;
        }
        live.open = true;
        live.spoke_at = Some(world.now());
        if let Some(options) = answer["configOptions"].as_array() {
            live.options.clone_from(options);
        }
        if let Some(commands) = answer.get("availableCommands") {
            live.commands = Some(commands.clone());
        }
        let (harness, joined, cwd) = (live.harness.clone(), live.replay_joined, live.cwd.clone());
        self.learn(world, &harness, answer.get("configOptions"));
        self.learn_commands(world, (&harness, &cwd), answer.get("availableCommands"));
        self.settle_later(world, id);
        let closed_mid_open =
            work.is_some_and(|work| self.opened(world, id, work, replay && !joined));
        let had_queued = self.live.get(id).is_some_and(|live| !live.queue.is_empty());
        self.pump(world, id);
        if closed_mid_open
            && !had_queued
            && self
                .live
                .get(id)
                .is_some_and(|live| live.unneeded() && live.queue.is_empty())
        {
            self.left(world, id, None);
        }
    }

    /// What waited for the opening, now the session is open: a client joins (from the replay's
    /// book when the harness answered before ending its replay), or a prompt goes on. Returns
    /// `true` when an opening caller had already called `session/close` while opening so the
    /// session may be released once nothing else is queued.
    fn opened(&mut self, world: &mut World, id: &SessionId, work: Work, unjoined: bool) -> bool {
        let Work::Open {
            from, how, page, ..
        } = &work
        else {
            self.put_ready(world, id, work);
            return false;
        };
        let (from, page) = (*from, *page);
        if self
            .closed
            .get(&from.conn)
            .is_some_and(|closed| closed.contains(id))
        {
            if let Some(live) = self.live.get_mut(id) {
                live.page = None;
            }
            self.answer_state(world, id, from);
            return true;
        }
        if unjoined {
            let tail = match how {
                How::Start(tail) | How::After(_, tail) => *tail,
                How::Now => None,
            };
            self.end_replay(world, id, from.conn, tail, page);
        }
        if page {
            self.answer_opened_page(world, id, from, how);
            return false;
        }
        if !unjoined && !matches!(how, How::Start(_)) && !self.replayed_to(id, from.conn) {
            let after = match how {
                How::After(cursor, _) => self
                    .streams
                    .get(id)
                    .and_then(|stream| stream.resume(cursor).ok()),
                How::Now | How::Start(_) => None,
            };
            let last = self.streams.get(id).map_or(0, super::stream::Stream::last);
            let replay_complete = after.is_some() || !matches!(how, How::Now);
            self.join(
                world,
                id,
                from.conn,
                &JoinFrom::After {
                    after: after.unwrap_or(last),
                    replay_complete,
                    older: None,
                },
            );
        }
        self.answer_state(world, id, from);
        false
    }

    /// Whether `conn` already watches the session (it joined at its replay's end).
    fn replayed_to(&self, id: &SessionId, conn: ConnId) -> bool {
        self.watching
            .get(&conn)
            .is_some_and(|sessions| sessions.contains_key(id))
    }

    /// The opening of a client that takes its history as a page is answered: with the page cut
    /// at the replay's end, or, with no replay, what came after its cursor or the book's newest
    /// part.
    fn answer_opened_page(&mut self, world: &mut World, id: &SessionId, from: Caller, how: &How) {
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
        self.answer_page(world, id, from, page);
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
        let book = self
            .streams
            .counted(id, super::stream::Stream::keep_replay)
            .flatten();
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
            let after = self.streams.get(id).map_or(0, super::stream::Stream::last);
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
}
