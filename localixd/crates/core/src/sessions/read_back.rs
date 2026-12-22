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

use super::live::{Live, Opened, Work};
use super::stream::Stream;
use super::{Sessions, Wait, Waiting};
use crate::{World, machine};

/// The harness's own method that reads a session's history back.
const READ: &str = "_session/read";

impl Sessions {
    /// Brings a client in with the history its harness has.
    pub(super) fn history_there(&mut self, world: &mut World, id: &SessionId, opened: Opened) {
        let Some(live) = self.live.get(id) else {
            return;
        };
        let whole = opened.how.tail().is_none();
        if live.open || !live.kept || whole {
            return self.reopen(world, id, Work::Open(opened), true);
        }
        let harness = live.harness.clone();
        match world.pool().reads(&harness) {
            Some(true) => self.ask_read(world, id, opened),
            Some(false) => self.reopen(world, id, Work::Open(opened), true),
            None => {
                world.warm(&harness);
                if world.pool().running(&harness).is_none() {
                    // It cannot start: the opening says why.
                    return self.reopen(world, id, Work::Open(opened), true);
                }
                self.wait_for_start(id, Work::Open(opened));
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
            if started && let Work::Open(opened) = work {
                self.history_there(world, &id, opened);
            } else {
                self.reopen(world, &id, work, true);
            }
        }
    }

    fn ask_read(&mut self, world: &mut World, id: &SessionId, opened: Opened) {
        self.streams.counted(id, Stream::forget_history);
        self.expect_replay(id, &opened);
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        let params = json!({
            "sessionId": live.harness_session,
            "cwd": opened.cwd,
            "replayFrom": { "type": "start" },
        });
        live.opening = true;
        live.queue.push_front(Work::Open(opened));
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
        let Some(Work::Open(opened)) = live.queue.pop_front() else {
            return;
        };
        if result.is_err() && !ended {
            self.streams.counted(id, Stream::drop_replay);
            if world.pool().running(&harness).is_none() {
                // Its process ended, which is told next (`harness_said`): started again then.
                return self.wait_for_start(id, Work::Open(opened));
            }
            return self.reopen(world, id, Work::Open(opened), true);
        }
        let asked = (opened.cwd.clone(), opened.mcp.clone());
        if self.opened(world, id, Work::Open(opened), !ended) {
            // Closed by its client meanwhile, or no longer its device's to open: let go, unless
            // others wait for it too.
            if self.live.get(id).is_some_and(Live::unneeded) {
                self.left(world, id, None);
            }
            return self.pump(world, id);
        }
        self.open_behind(world, id, asked);
    }
}
