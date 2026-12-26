//! Each client's call, answer and due moment handed to the family it belongs to: one match per
//! kind over the closed families, so a new family is a line in each and nothing else.

use super::Core;
use localixd_contracts::acp::Error;
use localixd_contracts::frame::AskId;
use serde_json::json;

use crate::access::{HoldId, hidden};
use crate::machine::{Caller, Due, Machine, Reply, Waiting};
use crate::route::Call;
use crate::{harnesses, sessions};

impl Core {
    /// A client's call to the family that serves it, past the gate.
    pub(super) fn dispatch(&mut self, from: Caller, call: Call) {
        match call {
            Call::Protocol(call) => self.protocol.call(&mut self.world, from, call),
            // A restarting daemon takes no new turn: it waits for those in flight alone.
            Call::Sessions(sessions::Call::Prompt(..)) if self.daemon.restarting() => {
                let error = Error::invalid_request().data(
                    json!({ "reason": "the daemon is restarting; send it again once it is back" }),
                );
                self.world.answer(from.conn, from.req, Err(error));
            }
            Call::Sessions(call) => self.sessions.call(&mut self.world, from, call),
            // Kept though the daemon restarts: it stands there when it is back.
            Call::Queue(call) => {
                let place = self.sessions.place(call.session());
                (self.queues).asked(&mut self.world, from, call, place.as_ref());
            }
            Call::Index(call) => self.index.call(&mut self.world, from, call),
            Call::Access(call) => self.access.call(&mut self.world, from, call),
            Call::Files(call) => self.files.call(&mut self.world, from, call),
            Call::Git(call) => self.git.call(&mut self.world, from, call),
            Call::Host(call) => self.host.call(&mut self.world, from, call),
            Call::Usage(call) => self.usage.call(&mut self.world, from, call),
            Call::Auth(call) => self.auth.call(&mut self.world, from, call),
            Call::Terminals(call) => self.terminals.call(&mut self.world, from, call),
            Call::Models(call) => self.models.call(&mut self.world, from, call),
            Call::Prefs(call) => self.prefs.call(&mut self.world, from, call),
            Call::Projects(call) => self.projects.call(&mut self.world, from, call),
            Call::Work(call) => {
                let terminals = (call.terminals().into_iter())
                    .filter_map(|id| {
                        let cwd = self.terminals.reached(&self.world, from.conn, &id)?;
                        Some((id, cwd))
                    })
                    .collect();
                self.work.call_named(&mut self.world, from, call, terminals);
            }
            Call::Computer(call) => {
                // One this device may not know of is as one nobody has: it is in no place.
                let place = call
                    .session()
                    .filter(|session| !hidden(&self.world, from.conn, session))
                    .and_then(|session| self.sessions.place(session));
                self.computer
                    .call(&mut self.world, from, call, place.as_ref());
            }
            Call::Daemon(call) => self.daemon.call(&mut self.world, from, call),
            Call::Account(call) => self.account.call(&mut self.world, from, call),
            Call::Screens(call) => self.screens.call(&mut self.world, from, call),
        }
    }

    /// A call the gate held goes to its family, or is answered with why not.
    pub(super) fn released(&mut self, hold: HoldId, verdict: Result<Option<String>, Error>) {
        let Some((from, call)) = self.held.remove(&hold) else {
            return;
        };
        let files = matches!(call, Call::Files(_));
        match call.released(verdict) {
            Ok(call) => self.dispatch(from, call),
            Err(error) if files => self.files.refused(&mut self.world, from, error),
            Err(error) => self.world.answer(from.conn, from.req, Err(error)),
        }
    }

    /// Delivers the reply to an in-flight ask, disarming its `S6` deadline if it went to a harness.
    pub(super) fn reply(&mut self, ask: AskId, reply: Reply) {
        if let Some(asked) = self.world.taken(ask) {
            self.route_reply(asked.waiting, reply);
        }
    }

    /// The devices' keeper's answer, which only a call of theirs waits for.
    pub(super) fn screens_back(&mut self, ask: AskId, answer: crate::io::ScreensAnswer) {
        if let Some(asked) = self.world.asks.remove(&ask)
            && let Waiting::Screens(waiting) = asked.waiting
        {
            self.screens.back(&mut self.world, waiting, answer);
        }
    }

    /// An answer to the family whose request it answers.
    pub(super) fn route_reply(&mut self, waiting: Waiting, reply: Reply) {
        match waiting {
            Waiting::Pool(harnesses::Waiting::Initialize(conn)) => match reply {
                Reply::Rpc(result) => self.world.initialized(conn, result),
                Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {}
            },
            Waiting::Sessions(waiting) => self.sessions.answered(&mut self.world, waiting, reply),
            Waiting::Bridge(relay) => {
                self.sessions.bridge.answered(&mut self.world, relay, reply);
            }
            Waiting::Queue(waiting) => self.queues.answered(&mut self.world, waiting, reply),
            Waiting::Index(waiting) => self.index.answered(&mut self.world, waiting, reply),
            Waiting::Access(waiting) => self.access.answered(&mut self.world, waiting, reply),
            Waiting::Files(waiting) => self.files.answered(&mut self.world, waiting, reply),
            Waiting::Git(waiting) => self.git.answered(&mut self.world, waiting, reply),
            Waiting::Host(waiting) => self.host.answered(&mut self.world, waiting, reply),
            Waiting::Auth(waiting) => self.auth.answered(&mut self.world, waiting, reply),
            Waiting::Usage(waiting) => self.usage.answered(&mut self.world, waiting, reply),
            Waiting::Terminals(waiting) => {
                self.terminals.answered(&mut self.world, waiting, reply);
            }
            Waiting::Models(waiting) => self.models.answered(&mut self.world, waiting, reply),
            Waiting::Prefs(waiting) => self.prefs.answered(&mut self.world, waiting, reply),
            Waiting::Work(waiting) => self.work.answered(&mut self.world, waiting, reply),
            Waiting::Projects(waiting) => {
                self.projects.answered(&mut self.world, waiting, reply);
            }
            Waiting::Daemon(waiting) => self.daemon.answered(&mut self.world, waiting, reply),
            Waiting::Account(waiting) => self.account.answered(&mut self.world, waiting, reply),
            Waiting::Screens(waiting) => self.screens.answered(&mut self.world, waiting, reply),
        }
    }

    /// A due moment to the family that armed it.
    pub(super) fn due(&mut self, due: Due) {
        match due {
            Due::Pool(harnesses::Due::Idle(conn)) => {
                self.sessions.stop_idle(&mut self.world, conn);
            }
            Due::Pool(harnesses::Due::Initialize(conn)) => self.world.initialize_due(conn),
            Due::Pool(harnesses::Due::Ask(ask)) => self.harness_ask_due(ask),
            Due::Sessions(due) => self.sessions.due(&mut self.world, due),
            Due::Bridge(relay) => self.sessions.bridge.due(&mut self.world, relay),
            Due::Index(due) => self.index.due(&mut self.world, due),
            Due::Access(due) => self.access.due(&mut self.world, due),
            Due::Files(due) => self.files.due(&mut self.world, due),
            Due::Usage(due) => self.usage.due(&mut self.world, due),
            Due::Terminals(due) => self.terminals.due(&mut self.world, due),
            Due::Daemon(due) => self.daemon.due(&mut self.world, due),
            Due::Computer(due) => self.computer.due(&mut self.world, due),
        }
    }
}
