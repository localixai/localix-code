//! The session list's changes, numbered: `<epoch>:<seq>`, the epoch random per daemon run, `seq`
//! counting every change told since it started. A list read carries the cursor it was read at, each
//! change the cursor it moves the list to, so a client applies only what is newer than what it has,
//! and one that comes back is given only what it missed while the latest [`CHANGES_KEPT`] cover it.
//! A turn's end is numbered too and kept apart (`ended`): `since` gives the last change of each
//! session but every turn that ended after the cursor, so a client that was away through two turns
//! learns of both. In memory only, gone with the daemon (D5).

use std::collections::{BTreeSet, VecDeque};

use localixd_contracts::ext::sessions::{SessionEntry, SessionOp, SessionsChanged};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::TurnEnded;
use localixd_contracts::stream::{Cursor, Epoch};

/// How many of the list's latest changes are kept for a client that comes back (`since`).
pub(crate) const CHANGES_KEPT: usize = 1_000;

/// Where a session is, as a device's grant decides whether it may list it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Where {
    pub(crate) folder: String,
    pub(crate) harness: HarnessId,
}

#[derive(Debug, Clone)]
struct Kept {
    seq: u64,
    at: Where,
    change: SessionsChanged,
}

/// What `_ai.localix/sessions/since` is answered from: the changes the asker may see, its cursor,
/// and whether the cursor was lost (another run, ahead of this one, older than is kept).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Since {
    pub(crate) changes: Vec<SessionsChanged>,
    pub(crate) ended: Vec<TurnEnded>,
    pub(crate) cursor: Cursor,
    pub(crate) reset: bool,
}

/// The numbered changes.
#[derive(Debug, Clone)]
pub(crate) struct Changes {
    epoch: Epoch,
    last: u64,
    kept: VecDeque<Kept>,
    /// The turns ended, numbered, at most [`CHANGES_KEPT`].
    ended: VecDeque<(u64, Where, TurnEnded)>,
    /// The number of the last ended turn no longer kept: a cursor before it is lost.
    ended_lost: u64,
}

impl Changes {
    /// No change yet, in the run `epoch`.
    pub(crate) fn new(epoch: Epoch) -> Self {
        Self {
            epoch,
            last: 0,
            kept: VecDeque::with_capacity(64),
            ended: VecDeque::with_capacity(16),
            ended_lost: 0,
        }
    }

    /// The number of the latest change: 0 before the first.
    pub(crate) const fn seq(&self) -> u64 {
        self.last
    }

    /// The list's place now; past [`Cursor::MOST_SEQ`] changes (never in one run) it stays there.
    pub(crate) fn cursor(&self) -> Cursor {
        let seq = self.last.min(Cursor::MOST_SEQ);
        Cursor::new(self.epoch.clone(), seq).unwrap_or_else(|| self.cursor_zero())
    }

    fn cursor_zero(&self) -> Cursor {
        Cursor::new(self.epoch.clone(), 0).unwrap_or_else(|| self.cursor_zero())
    }

    /// Numbers a change and keeps it; what is sent carries its cursor.
    pub(crate) fn add(
        &mut self,
        at: Where,
        op: SessionOp,
        session_id: SessionId,
        session: Option<SessionEntry>,
    ) -> SessionsChanged {
        self.last = self.last.saturating_add(1);
        let told = SessionsChanged {
            op: op.into(),
            session_id,
            session,
            cursor: Some(self.cursor()),
        };
        self.kept.push_back(Kept {
            seq: self.last,
            at,
            change: told.clone(),
        });
        if self.kept.len() > CHANGES_KEPT {
            self.kept.pop_front();
        }
        told
    }

    /// Keeps a turn's end under the number of the change that told its session idle, made just
    /// before it (`own.rs`), so the list's cursor is the same with or without it.
    pub(crate) fn turn_ended(&mut self, at: Where, ended: TurnEnded) {
        self.ended.push_back((self.last, at, ended));
        if self.ended.len() > CHANGES_KEPT
            && let Some((seq, _, _)) = self.ended.pop_front()
        {
            self.ended_lost = seq;
        }
    }

    /// The changes after `cursor` that `may` lets the asker see, the last of each session,
    /// oldest first; `reset` when the cursor is of another run, ahead of this one, or older than
    /// is kept.
    pub(crate) fn since(&self, cursor: &Cursor, may: impl Fn(&Where) -> bool) -> Since {
        let oldest = self
            .kept
            .front()
            .map_or(self.last.saturating_add(1), |kept| kept.seq);
        let lost = cursor.epoch() != &self.epoch
            || cursor.seq() > self.last
            || cursor.seq().saturating_add(1) < oldest
            || cursor.seq() < self.ended_lost;
        if lost {
            return Since {
                changes: Vec::new(),
                ended: Vec::new(),
                cursor: self.cursor(),
                reset: true,
            };
        }
        // Walk only the missed suffix. A hidden change cannot shadow an older visible
        // change for the same session (S1). Keep references until we know the final order.
        let mut seen = BTreeSet::new();
        let mut latest = Vec::new();
        for kept in self.kept.iter().rev() {
            if kept.seq <= cursor.seq() {
                break;
            }
            if may(&kept.at) && seen.insert(&kept.change.session_id) {
                latest.push(&kept.change);
            }
        }
        let ended = (self.ended.iter())
            .filter(|(seq, at, _)| *seq > cursor.seq() && may(at))
            .map(|(_, _, ended)| ended.clone())
            .collect();
        Since {
            changes: latest.into_iter().rev().cloned().collect(),
            ended,
            cursor: self.cursor(),
            reset: false,
        }
    }
}
