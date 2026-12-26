//! A session opened again in its harness: `session/resume`, with its history replayed to the client
//! that asked alone when it asked for history (`recorded.rs`). What waited for the opening goes on
//! once the harness answered, or is answered why it could not be opened; what the harness then says of
//! the session's options otherwise than its watchers were told is told to them first.

use localixd_contracts::acp::{Error, ErrorCode};
use localixd_contracts::ids::SessionId;
use serde_json::{Value, json};

use super::feed::JoinFrom;
use super::live::{How, Opened, Work};
use super::{Sessions, Wait, Waiting};
use crate::World;
use crate::machine;

impl Sessions {
    pub(super) fn reopen(&mut self, world: &mut World, id: &SessionId, work: Work, replay: bool) {
        // What is in memory is still its history: its file is as the daemon's own work left it,
        // or its harness has just read it back.
        let known = matches!(work, Work::Behind { .. }) || self.remembered(world, id);
        if replay && let Work::Open(opened) = &work {
            self.expect_replay(id, opened);
        }
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let (cwd, mcp) = match &work {
            Work::Open(Opened { cwd, mcp, .. }) | Work::Behind { cwd, mcp, .. } => {
                (cwd.clone(), mcp.clone())
            }
            Work::Prompt(_) | Work::Configure { .. } => (live.cwd.clone(), json!([])),
        };
        let kept = if live.open {
            live.mcp_servers.clone().or_else(|| live.made_mcp.clone())
        } else {
            None
        };
        let mcp = kept.unwrap_or(mcp);
        if !live.open && !known {
            self.streams
                .counted(id, super::stream::Stream::forget_history);
        }
        let chat = crate::bridge::Chat::Session(id.clone());
        let servers = self.bridge.servers(world.mcp_bridge(), &chat, &mcp);
        let mut request =
            json!({ "sessionId": live.harness_session, "cwd": cwd, "mcpServers": servers });
        if replay {
            request["replayFrom"] = json!({ "type": "start" });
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
        let told = self.state_of(world, id);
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
        self.learn_from_session(world, &harness, answer.get("configOptions"));
        self.learn_commands(world, (&harness, &cwd), answer.get("availableCommands"));
        self.settle_later(world, id);
        // A process started anew may have options of its own (a mode that asks for less): whoever
        // watches hears of them before what they asked for is done. One that opens it has them in
        // its answer, and one opened behind its clients tells them itself.
        let asked = matches!(work, Some(Work::Prompt(_) | Work::Configure { .. }));
        if asked && (self.live.get(id)).is_some_and(|live| !live.peers.is_empty()) {
            super::remembered::tell_otherwise(self, world, id, &told);
        }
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
    /// `true` when an opening caller had already called `session/close` while opening, or its
    /// device may do what it asked no more (`narrowed.rs`), so the session may be released once
    /// nothing else is queued.
    pub(super) fn opened(
        &mut self,
        world: &mut World,
        id: &SessionId,
        work: Work,
        unjoined: bool,
    ) -> bool {
        if let Work::Behind { told, .. } = &work {
            return self.opened_behind(world, id, told);
        }
        if self.overruled(world, id, &work) {
            // The history came all the same: it is the session's, for whoever opens it next.
            if let (true, Some(from)) = (unjoined, work.from()) {
                self.end_replay(world, id, from.conn, None, false);
            }
            if let Some(live) = self.live.get_mut(id) {
                live.page = None;
            }
            return true;
        }
        let Work::Open(Opened {
            from, how, page, ..
        }) = work
        else {
            self.put_ready(world, id, work);
            return false;
        };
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
            self.end_replay(world, id, from.conn, how.tail(), page);
        }
        if page {
            self.answer_opened_page(world, id, from, &how);
            return false;
        }
        if !unjoined && !matches!(how, How::Start(_)) && !self.watches(id, from.conn) {
            let last = self.streams.get(id).map_or(0, super::stream::Stream::last);
            let after = self.resumed_at(id, &how).unwrap_or(last);
            let replay_complete = matches!(how, How::After(..));
            self.join(
                world,
                id,
                from.conn,
                &JoinFrom::after(after, replay_complete),
            );
        }
        self.answer_state(world, id, from);
        false
    }

    /// The update a client that asks `how` goes on after: its cursor's, when it has one the
    /// stream can still resume.
    pub(super) fn resumed_at(&self, id: &SessionId, how: &How) -> Option<u64> {
        let How::After(cursor, _) = how else {
            return None;
        };
        self.streams.get(id)?.resume(cursor).ok()
    }
}
