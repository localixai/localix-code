//! A history read back by its harness before the session is opened. A chat the daemon does not
//! remember (`remembered.rs`) has its history with its harness alone. Opening the session there
//! gives it, but starts the agent's program first, which takes a second or more; a harness that
//! says it reads sessions (`access::boundary::reads_sessions`) gives the history without that, as
//! the same updates a replay is: from disk in a moment, or no sooner than an opening where it
//! starts the same program to read (`benches/results/2026-12-22-fast-core.md`). So the client is
//! answered with what was read, and the session is opened behind it, asked for no history
//! ([`super::live::Work::Behind`]).
//!
//! Whether a harness reads is known once it answered `initialize`; for one not started yet the
//! opening waits for that alone (`Sessions::starting`). A harness that does not read, refuses to,
//! or ends while it does opens the session as ever, what was read of it forgotten; so does a
//! client that asked for the whole history, which is sent each update as it comes and could not
//! take back half a read.

use localixd_contracts::acp::Error;
use localixd_contracts::ids::{HarnessId, SessionId};
use serde_json::{Value, json};

use super::live::{How, Work};
use super::stream::Stream;
use super::{Sessions, Wait, Waiting};
use crate::{World, machine};

/// The harness's own method that reads a session's history back.
const READ: &str = "_session/read";

impl Sessions {
    /// Brings a client in with the history its harness has.
    pub(super) fn history_there(&mut self, world: &mut World, id: &SessionId, work: Work) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        let its_end = matches!(
            work,
            Work::Open {
                how: How::Start(Some(_)) | How::After(_, Some(_)),
                ..
            }
        );
        if live.open || !live.kept || !its_end {
            return self.reopen(world, id, work, true);
        }
        let harness = live.harness.clone();
        match world.pool().reads(&harness) {
            Some(true) => self.ask_read(world, id, work),
            Some(false) => self.reopen(world, id, work, true),
            None => {
                world.warm(&harness);
                if world.pool().running(&harness).is_none() {
                    // It cannot start: the opening says why.
                    return self.reopen(world, id, work, true);
                }
                self.wait_for_start(id, work);
            }
        }
    }

    /// The opening waits until its session's harness has said what it can do, or has ended.
    fn wait_for_start(&mut self, id: &SessionId, work: Work) {
        if let Some(live) = self.live.get_mut(id) {
            live.opening = true;
            live.queue.push_front(work);
            self.starting.insert(id.clone());
        }
    }

    /// `harness` said what it can do (`started`) or its process ended: the openings that waited
    /// for that go on.
    pub(super) fn harness_said(&mut self, world: &mut World, harness: &HarnessId, started: bool) {
        let live = &self.live;
        let theirs = |id: &SessionId| live.get(id).is_none_or(|live| live.harness == *harness);
        let waiting: Vec<SessionId> = self.starting.extract_if(.., theirs).collect();
        for id in waiting {
            let Some(live) = self.live.get_mut(&id) else {
                continue;
            };
            live.opening = false;
            let Some(work) = live.queue.pop_front() else {
                continue;
            };
            if started {
                self.history_there(world, &id, work);
            } else {
                self.reopen(world, &id, work, true);
            }
        }
    }

    fn ask_read(&mut self, world: &mut World, id: &SessionId, work: Work) {
        self.streams.counted(id, Stream::forget_history);
        self.expect_replay(id, &work);
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let cwd = match &work {
            Work::Open { cwd, .. } => cwd.clone(),
            Work::Prompt { .. } | Work::Configure { .. } | Work::Behind { .. } => live.cwd.clone(),
        };
        let params = json!({
            "sessionId": live.harness_session,
            "cwd": cwd,
            "replayFrom": { "type": "start" },
        });
        live.opening = true;
        live.queue.push_front(work);
        let harness = live.harness.clone();
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Read { id: id.clone() }));
        match world.ask_harness(&harness, READ, params, waiting) {
            Ok(ask) => self.arm_open(world, id, ask, true),
            Err(error) => self.read(world, id, &Err(error)),
        }
    }

    /// The harness read the history: its client is answered with it, and the session opened
    /// behind. Or it did not, and opens the session as ever.
    pub(super) fn read(
        &mut self,
        world: &mut World,
        id: &SessionId,
        result: &Result<Value, Error>,
    ) {
        self.disarm_open(world, id);
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        live.opening = false;
        live.replay = None;
        let ended = live.replay_joined;
        let harness = live.harness.clone();
        let Some(work) = live.queue.pop_front() else {
            return;
        };
        if result.is_err() && !ended {
            self.streams.counted(id, Stream::drop_replay);
            if world.pool().running(&harness).is_none() {
                // Its process ended, which is told next (`harness_said`): started again then.
                return self.wait_for_start(id, work);
            }
            return self.reopen(world, id, work, true);
        }
        let asked = match &work {
            Work::Open { cwd, mcp, .. } => (cwd.clone(), mcp.clone()),
            Work::Prompt { .. } | Work::Configure { .. } | Work::Behind { .. } => return,
        };
        if self.opened(world, id, work, !ended) {
            // Closed by its client meanwhile: nobody is there to open it for.
            self.left(world, id, None);
            return self.pump(world, id);
        }
        self.open_behind(world, id, asked);
    }
}
