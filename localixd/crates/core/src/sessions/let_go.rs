//! A session's file as its harness lets the session go. An agent's program writes lines of its
//! own into the session's file as it ends, so the file is no longer the one the daemon last
//! printed though nobody went on with the session, and the daemon would forget a chat it knows
//! whole (`remembered.rs`). So before the daemon has a session let go (its harness's process
//! stopped once idle, the session closed there past the held bound), its file is compared with
//! its print. The same: what is written until the harness is done is the harness's own, and the
//! file is printed anew a moment after. Another: the session was gone on with outside, and what
//! was kept of it goes. A process that ends unasked gives no such moment; its sessions' files are
//! compared at use with the print of before (`outside.rs`).

use std::time::Duration;

use localixd_contracts::ids::{HarnessId, SessionId};
use serde_json::json;

use super::outside::OWN_WRITES_MS;
use super::stream::Stream;
use super::{Sessions, Wait, Waiting};
use crate::io::{Print, ReadCall};
use crate::machine::{self, Caller};
use crate::{HarnessConn, World};

/// How a session is let go once its file was compared.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum LetGo {
    /// The harness's process is stopped, once the file of every session open in it was compared.
    Stop(HarnessConn),
    /// The session is closed in its harness, for the client whose close it is.
    Close {
        harness: HarnessId,
        theirs: String,
        from: Option<Caller>,
    },
}

/// A process to be stopped as idle, while the files of its sessions are compared.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Stopping {
    sessions: Vec<SessionId>,
    /// How many of them are not compared yet.
    left: usize,
}

impl Sessions {
    /// The idle stop of `conn` is due: it is stopped once the files of its sessions were
    /// compared, unless something uses it by then (`World::idle_due`).
    pub(crate) fn stop_idle(&mut self, world: &mut World, conn: HarnessConn) {
        let harness = world.pool().harness_of(conn).cloned();
        let sessions = harness.map_or_else(Vec::new, |harness| self.live.in_harness(&harness));
        let sessions: Vec<SessionId> = (sessions.into_iter())
            .filter(|id| self.live.get(id).is_some_and(|live| live.open))
            .filter(|id| self.compare(world, id, LetGo::Stop(conn)))
            .collect();
        if sessions.is_empty() {
            world.idle_due(conn);
        } else {
            let left = sessions.len();
            self.stopping.insert(conn, Stopping { sessions, left });
        }
    }

    /// Closes a session no longer served in its harness, its file compared first when a print of
    /// it is known.
    pub(super) fn close_in_harness(&mut self, world: &mut World, id: &SessionId, close: LetGo) {
        if !self.compare(world, id, close.clone()) {
            self.let_go(world, id, close);
        }
    }

    /// Prints the session's file for `then`; false when no print of it is known to compare.
    fn compare(&self, world: &mut World, id: &SessionId, then: LetGo) -> bool {
        let known = self.printed_file(id);
        let Some(path) = (self.seen.get(id).filter(|_| known)).and_then(|seen| seen.path.clone())
        else {
            return false;
        };
        let wait = Wait::LetGo {
            id: id.clone(),
            then,
        };
        world.read(
            ReadCall::Print(path),
            machine::Waiting::Sessions(Waiting(wait)),
        );
        true
    }

    /// The file printed again before the session is let go.
    pub(super) fn compared(
        &mut self,
        world: &mut World,
        id: &SessionId,
        then: LetGo,
        print: Option<&Print>,
    ) {
        if let Some(seen) = self.seen.get_mut(id)
            && seen.print.is_some()
        {
            seen.let_go = seen.print.as_ref() == print;
            if !seen.let_go {
                seen.print = None;
                self.streams.counted(id, Stream::forget_history);
            }
        }
        self.let_go(world, id, then);
    }

    fn let_go(&mut self, world: &mut World, id: &SessionId, then: LetGo) {
        match then {
            LetGo::Stop(conn) => {
                if let Some(stopping) = self.stopping.get_mut(&conn) {
                    stopping.left = stopping.left.saturating_sub(1);
                    if stopping.left > 0 {
                        return;
                    }
                }
                let sessions = (self.stopping.remove(&conn)).map_or_default(|gone| gone.sessions);
                if !world.idle_due(conn) {
                    self.not_let_go(&sessions);
                }
            }
            LetGo::Close {
                harness,
                theirs,
                from,
            } => {
                // Served again meanwhile, it stays open there; a harness that ended has nothing
                // open.
                let gone = self.live.get(id).is_none() && world.pool().running(&harness).is_some();
                let waiting = Wait::Closed {
                    from,
                    id: Some(id.clone()),
                };
                let waiting = machine::Waiting::Sessions(Waiting(waiting));
                let params = json!({ "sessionId": theirs });
                if gone
                    && world
                        .ask_harness(&harness, "session/close", params, waiting)
                        .is_ok()
                {
                    return;
                }
                self.not_let_go(std::slice::from_ref(id));
                if let Some(from) = from {
                    world.answer(from.conn, from.req, Ok(json!({})));
                }
            }
        }
    }

    /// These sessions were not let go after all: what comes into their files from now on is
    /// anybody's.
    fn not_let_go(&mut self, sessions: &[SessionId]) {
        for id in sessions {
            if let Some(seen) = self.seen.get_mut(id) {
                seen.let_go = false;
            }
        }
    }

    /// The harness let the session go: what it wrote into the file since that was compared is its
    /// own, and the file is printed anew once it is done.
    pub(super) fn went(&mut self, world: &mut World, id: &SessionId) {
        let Some(seen) = self.seen.get_mut(id) else {
            return;
        };
        if std::mem::take(&mut seen.let_go) {
            seen.print = None;
            seen.settle_at = Some(world.now().after(Duration::from_millis(OWN_WRITES_MS)));
            self.arm_settle(world);
        }
    }
}
