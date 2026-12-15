//! What a harness does outside the daemon: heard from the folder it keeps its sessions in, by the
//! names of the files changed. A changed name of a session the daemon is busy in is its own; any
//! other has the sessions it names read again. Where an outside turn stands is read from the file
//! by its harness's turn marks (`observed.rs`); a harness that gives none has its session shown
//! `unknown` once written outside: a write alone does not say a turn runs, and silence never says
//! one ended (E5), so no moment of quiet is waited for.

use std::collections::BTreeSet;

use localixd_contracts::ext::sessions::SessionOp;
use localixd_contracts::ids::{HarnessId, SessionId, TurnId};
use localixd_contracts::meta::{TurnState, TurnStop};
use localixd_contracts::time::Timestamp;

use super::Index;
use super::changes::Where;
use super::reads::Want;
use crate::World;
use crate::io::WatchCall;

/// A session's turn as seen outside the daemon: inferred from its files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Outside {
    pub(crate) harness: HarnessId,
    /// When this state was seen, as the wire writes it.
    pub(crate) since: Option<Timestamp>,
    /// `running`, `idle` after a turn seen to end, or `unknown`.
    pub(crate) state: TurnState,
    /// The turn running or last ended, when one was seen.
    pub(crate) turn: Option<TurnId>,
    /// Why the last turn ended.
    pub(crate) stop: Option<TurnStop>,
}

impl Outside {
    /// A turn seen to begin.
    pub(crate) const fn running(
        harness: HarnessId,
        turn: TurnId,
        since: Option<Timestamp>,
    ) -> Self {
        Self {
            harness,
            since,
            state: TurnState::Running,
            turn: Some(turn),
            stop: None,
        }
    }

    /// A turn seen to end.
    pub(crate) const fn ended(
        harness: HarnessId,
        turn: Option<TurnId>,
        stop: TurnStop,
        since: Option<Timestamp>,
    ) -> Self {
        Self {
            harness,
            since,
            state: TurnState::Idle,
            turn,
            stop: Some(stop),
        }
    }

    /// Written outside by a harness whose files say nothing of its turns.
    const fn unknown(harness: HarnessId, since: Option<Timestamp>) -> Self {
        Self {
            harness,
            since,
            state: TurnState::Unknown,
            turn: None,
            stop: None,
        }
    }
}

impl Index {
    /// Follows the folder the harness keeps its sessions in from now on, before any of its list
    /// is read, so nothing written meanwhile goes unheard; asked once per harness.
    pub(crate) fn follow(&mut self, world: &mut World, harness: &HarnessId) {
        if self.followed.contains(harness) {
            return;
        }
        let Some(root) = world
            .pool()
            .entry(harness)
            .and_then(|entry| entry.sessions_dir.clone())
        else {
            return;
        };
        self.followed.insert(harness.clone());
        world.watch(WatchCall::Follow {
            harness: harness.clone(),
            root,
        });
    }

    /// Names of files changed in a harness's sessions folder (`None`: not known which). The rest
    /// of a session the daemon is busy in are read now when a client listens and the harness was
    /// read before, else when one next lists.
    pub(crate) fn heard(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        names: Option<Vec<String>>,
    ) {
        let listening = world.peers().iter().any(|(_, peer)| peer.initialized());
        let now = listening && self.built(harness);
        let Some(names) = names else {
            return self.want(world, harness, Want::All, now);
        };
        let busy: Vec<String> = self
            .rows
            .in_harness(harness)
            .into_iter()
            .filter(|id| self.own_now(world.now(), id))
            .filter_map(|id| {
                self.rows
                    .get(&id)
                    .and_then(|row| row.harness_session.clone())
            })
            .collect();
        let outside: BTreeSet<String> = names
            .into_iter()
            .filter(|name| !busy.iter().any(|id| name.contains(id.as_str())))
            .collect();
        if outside.is_empty() {
            return;
        }
        self.observe(world, harness, outside.iter());
        self.want(world, harness, Want::Names(outside), now);
    }

    /// A row's change from a read: one an outside write named shows its turn as its file says it,
    /// or `unknown` when its harness gives no marks.
    pub(crate) fn told(&mut self, world: &mut World, id: &SessionId, op: SessionOp, named: bool) {
        if named && let Some(row) = self.rows.get(id) {
            let harness = row.harness.clone();
            if self.marks.contains_key(&harness) {
                if let Some(turn) = self.seen_turn(&harness, id) {
                    self.outside.insert(id.clone(), turn);
                }
            } else if !self.outside.contains_key(id) {
                self.outside
                    .insert(id.clone(), Outside::unknown(harness, world.wall()));
            }
        }
        self.tell_row(world, id, op);
    }

    /// The harness no longer lists the session.
    pub(crate) fn drop_row(&mut self, world: &mut World, id: &SessionId) {
        let Some(row) = self.rows.remove(id) else {
            return;
        };
        self.outside.remove(id);
        let at = Where {
            folder: row.cwd,
            harness: row.harness,
        };
        self.tell(world, at, SessionOp::Deleted, id.clone(), None);
    }
}
