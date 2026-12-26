//! The sessions the daemon serves now: who watches each, what its harness last said of it, and the
//! work waiting for its opening. One opening of a session at a time: two clients loading one
//! session each get its whole history, in turn.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::{HarnessId, SessionId, TurnId};
use localixd_contracts::meta::{TurnSource, TurnStop};
use localixd_contracts::stream::Cursor;
use localixd_contracts::time::Now;
use serde_json::Value;

use super::book::Bounds;
use super::prompt::Prompt;
use super::turn_state::{Said, Shown};
use crate::ConnId;
use crate::machine::Caller;

/// How a client opens a session: after its cursor, with the whole history or its newest part,
/// or from now on (ACP's resume without `replayFrom`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum How {
    /// No history: every update from now on, with the running turn from its start.
    Now,
    /// The whole history, or its newest part within the bounds (`_ai.localix/tail`).
    Start(Option<Bounds>),
    /// The updates after the cursor; when it cannot be resumed, the history (its tail if said).
    After(Cursor, Option<Bounds>),
}

impl How {
    /// The bounds of the newest part it asks for; none when it asks for the whole history or for
    /// no history.
    pub(crate) const fn tail(&self) -> Option<Bounds> {
        match self {
            Self::Start(tail) | Self::After(_, tail) => *tail,
            Self::Now => None,
        }
    }
}

/// A client's opening of a session (`session/resume`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Opened {
    /// Who asked.
    pub(crate) from: Caller,
    /// From where.
    pub(crate) how: How,
    /// The folder it asked with.
    pub(crate) cwd: String,
    /// The MCP servers it asked with.
    pub(crate) mcp: Value,
    /// It takes the history in the answer (`_ai.localix/page`, `page.rs`).
    pub(crate) page: bool,
    /// What its device may do now.
    pub(crate) grant: Option<DeviceGrant>,
}

/// What waits for the session's opening. Each a client asked for carries its device's grant, kept
/// as `access.toml` has it now ([`Work::regrant`]; none once the device is let in no more): the
/// work is decided on it as it is taken up, when the connection that asked may be gone.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Work {
    /// A client opens it, answered with the session's state.
    Open(Opened),
    /// A prompt from a client not watching it yet, or of its queue: opened from now on, then put.
    Prompt(Prompt),
    /// An option set in a session its harness has not open now: opened, then set.
    Configure {
        /// Who asked.
        from: Caller,
        /// The request's params as sent.
        raw: Value,
        /// What its device may do now.
        grant: Option<DeviceGrant>,
    },
    /// Opened behind clients already answered from memory (`remembered.rs`): nobody waits for it.
    Behind {
        /// The folder its client asked with.
        cwd: String,
        /// The MCP servers its client asked with.
        mcp: Value,
        /// The session's state as its client was told it.
        told: Value,
    },
}

impl Work {
    /// Who waits for it.
    pub(crate) const fn from(&self) -> Option<Caller> {
        match self {
            Self::Open(Opened { from, .. }) | Self::Configure { from, .. } => Some(*from),
            Self::Prompt(prompt) => prompt.by.client(),
            Self::Behind { .. } => None,
        }
    }

    /// `access.toml` holds `grants` now: the work keeps its device's, or none when it is not
    /// among them.
    pub(crate) fn regrant(&mut self, grants: &[DeviceGrant]) {
        if let Self::Open(Opened { grant, .. })
        | Self::Prompt(Prompt { grant, .. })
        | Self::Configure { grant, .. } = self
        {
            *grant = grant.take().and_then(|had| {
                let now = grants.iter().find(|now| now.device == had.device);
                now.cloned()
            });
        }
    }
}

/// A replay of the history the harness is giving: to whom (none: given up on, dropped), for a
/// tail the bounds its end is cut to, and whether its client takes it as a page (`page.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Replay {
    pub(crate) to: Option<ConnId>,
    pub(crate) tail: Option<Bounds>,
    pub(crate) page: bool,
}

/// A session served now.
#[derive(Debug, Clone)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a fact its own event changes (a turn, a move, the harness's process, its first turn, an opening, a replay's end); no two are one state"
)]
pub(crate) struct Live {
    pub(crate) harness: HarnessId,
    pub(crate) harness_session: String,
    pub(crate) cwd: String,
    pub(crate) peers: BTreeSet<ConnId>,
    /// A turn is under way (D6: only `session/cancel` ends one early).
    pub(crate) running: bool,
    /// Prompts its harness was given and has not answered: each begins a turn, or joins one.
    pub(crate) prompting: usize,
    /// Work beside the turn the harness last listed (`state_update.background`).
    pub(crate) background: usize,
    /// Not kept by its harness yet (made by `session/new`, never prompted): its picker offers
    /// every harness.
    pub(crate) switchable: bool,
    /// Stopped while no turn ran: a prompt of its queue on its way is not given to its harness.
    pub(crate) halted: bool,
    /// Moving to another harness (`moves.rs`): what else asks waits in `queue` until it is there.
    pub(crate) moving: bool,
    /// The harness has it open; false after its process ended.
    pub(crate) open: bool,
    /// Its harness keeps it (it had a turn, or the harness listed it): one not kept is made anew
    /// when its harness no longer finds it (`remade.rs`).
    pub(crate) kept: bool,
    pub(crate) replay: Option<Replay>,
    pub(crate) replay_joined: bool,
    /// The peer the harness last replayed to, while history may trail that replay's end.
    pub(crate) trailing: Option<ConnId>,
    /// The page cut at a replay's end for the client opening the session, until the harness
    /// answers the opening (`page.rs`).
    pub(crate) page: Option<super::page::Page>,
    pub(crate) options: Vec<Value>,
    pub(crate) commands: Option<Value>,
    /// The number of the running turn's first update, for a client joining mid-turn.
    pub(crate) turn_from: Option<u64>,
    /// An opening is under way; what else waits for it is `queue`.
    pub(crate) opening: bool,
    pub(crate) queue: VecDeque<Work>,
    pub(crate) mcp_servers: Option<Value>,
    pub(crate) made_mcp: Option<Value>,
    /// When its harness last spoke of it or the daemon last asked of it.
    pub(crate) spoke_at: Option<Now>,
    /// Its open questions, by the sessions' number for each.
    pub(crate) asks: BTreeSet<u64>,
    /// The turn as the list last heard it (`Event::Turned`).
    pub(crate) turn: Shown,
    /// What the harness last said of its work (`state_update`).
    pub(crate) said: Said,
    /// The turn running, or the last one; none before the first.
    pub(crate) turn_id: Option<TurnId>,
    /// Why the last turn ended, when it is known.
    pub(crate) stop: Option<TurnStop>,
    /// Who said where the turn stands last: its harness, or the daemon when it ended it.
    pub(crate) source: TurnSource,
    /// The title its harness last gave it (`Event::Titled`).
    pub(crate) title: Option<String>,
    /// The title the person gave it (`_ai.localix/session/rename`, kept by the store): what its
    /// watchers are told in place of the harness's.
    pub(crate) person_title: Option<String>,
    /// Whose it is when it is a system session; none for a chat (`system.rs`).
    pub(crate) owner: Option<super::system::Owner>,
}

impl Live {
    pub(crate) fn new(harness: HarnessId, harness_session: String, cwd: String) -> Self {
        Self {
            harness,
            harness_session,
            cwd,
            peers: BTreeSet::new(),
            running: false,
            prompting: 0,
            background: 0,
            switchable: false,
            halted: false,
            moving: false,
            open: false,
            kept: false,
            replay: None,
            replay_joined: false,
            trailing: None,
            page: None,
            options: Vec::new(),
            commands: None,
            turn_from: None,
            opening: false,
            queue: VecDeque::new(),
            mcp_servers: None,
            made_mcp: None,
            spoke_at: None,
            asks: BTreeSet::new(),
            turn: Shown::first(),
            said: Said::Idle,
            turn_id: None,
            stop: None,
            source: TurnSource::Harness,
            title: None,
            person_title: None,
            owner: None,
        }
    }

    /// Whether a turn runs, or is about to: its harness has a prompt it did not answer.
    pub(crate) const fn turning(&self) -> bool {
        self.running || self.prompting > 0
    }

    /// Something runs in it: its turn, or work the harness reported beside it.
    pub(crate) const fn busy(&self) -> bool {
        self.running || self.background > 0
    }

    /// Something of it is under way: a turn, work beside one, a question, an opening (its file's
    /// comparing before one too), a move, or what waits for that.
    pub(crate) fn works(&self) -> bool {
        self.busy()
            || !self.asks.is_empty()
            || self.opening
            || self.moving
            || !self.queue.is_empty()
    }

    /// Nothing needs it open: nobody watches it and nothing of it is under way.
    pub(crate) fn unneeded(&self) -> bool {
        self.peers.is_empty() && !self.works()
    }
}

/// The most subagent sessions followed at once, over every session (S6): a parent's subagent
/// named past it is not followed, and its own updates are dropped as any unknown session's.
pub(crate) const MOST_SUBAGENTS: usize = 1024;

/// The live sessions by our id and by the harness session each stands for, and the subagents'
/// own sessions by the session that started each (its parent's `subagent_update` names it).
#[derive(Debug, Clone, Default)]
pub(crate) struct Table {
    by_id: BTreeMap<SessionId, Live>,
    by_harness: BTreeMap<HarnessId, BTreeMap<String, SessionId>>,
    subagents: BTreeMap<HarnessId, BTreeMap<String, SessionId>>,
    subagent_count: usize,
}

impl Table {
    pub(crate) fn get(&self, id: &SessionId) -> Option<&Live> {
        self.by_id.get(id)
    }

    pub(crate) fn get_mut(&mut self, id: &SessionId) -> Option<&mut Live> {
        self.by_id.get_mut(id)
    }

    pub(crate) fn len(&self) -> usize {
        self.by_id.len()
    }

    /// The system sessions `conn` made.
    pub(crate) fn owned_by(&self, conn: ConnId) -> Vec<SessionId> {
        let of_conn = |live: &Live| live.owner.is_some_and(|owner| owner.conn == conn);
        let mine = self.by_id.iter().filter(|(_, live)| of_conn(live));
        mine.map(|(id, _)| id.clone()).collect()
    }

    /// Everything that waits for a session's opening.
    pub(crate) fn waiting(&mut self) -> impl Iterator<Item = &mut Work> {
        self.by_id.values_mut().flat_map(|live| &mut live.queue)
    }

    /// The session a harness's own session id stands for.
    pub(crate) fn of(&self, harness: &HarnessId, harness_session: &str) -> Option<SessionId> {
        self.by_harness.get(harness)?.get(harness_session).cloned()
    }

    pub(crate) fn add(&mut self, id: SessionId, live: Live) {
        self.by_harness
            .entry(live.harness.clone())
            .or_default()
            .insert(live.harness_session.clone(), id.clone());
        self.by_id.insert(id, live);
    }

    pub(crate) fn remove(&mut self, id: &SessionId) -> Option<Live> {
        let live = self.by_id.remove(id)?;
        if let Some(entries) = self.by_harness.get_mut(&live.harness) {
            entries.remove(&live.harness_session);
            if entries.is_empty() {
                self.by_harness.remove(&live.harness);
            }
        }
        let mut removed = 0usize;
        self.subagents.retain(|_, entries| {
            let before = entries.len();
            entries.retain(|_, parent| parent != id);
            removed = removed.saturating_add(before.saturating_sub(entries.len()));
            !entries.is_empty()
        });
        self.subagent_count = self.subagent_count.saturating_sub(removed);
        Some(live)
    }

    /// Follows the harness's session `child`, a subagent `parent` started; none past
    /// [`MOST_SUBAGENTS`], and never one of the harness's own sessions.
    pub(crate) fn follow_subagent(&mut self, harness: &HarnessId, child: &str, parent: &SessionId) {
        if self
            .by_harness
            .get(harness)
            .is_some_and(|entries| entries.contains_key(child))
        {
            return;
        }
        let existing = self
            .subagents
            .get(harness)
            .is_some_and(|entries| entries.contains_key(child));
        if !existing && self.subagent_count >= MOST_SUBAGENTS {
            return;
        }
        let prev = self
            .subagents
            .entry(harness.clone())
            .or_default()
            .insert(child.to_owned(), parent.clone());
        if prev.is_none() {
            self.subagent_count = self.subagent_count.saturating_add(1);
        }
    }

    /// The session that started the harness's session `child`, when that is a subagent's.
    pub(crate) fn parent_of(&self, harness: &HarnessId, child: &str) -> Option<SessionId> {
        self.subagents.get(harness)?.get(child).cloned()
    }

    /// The harness running subagent `child` and the session that started it, when `conn` watches
    /// that session: whom a client may name to stop that subagent's work, its grant decided in
    /// the parent's place (S1).
    pub(crate) fn subagent_watched_by(
        &self,
        child: &str,
        conn: ConnId,
    ) -> Option<(HarnessId, SessionId)> {
        self.subagents.iter().find_map(|(harness, entries)| {
            let parent = entries.get(child)?;
            let watched = self
                .by_id
                .get(parent)
                .is_some_and(|live| live.peers.contains(&conn));
            watched.then(|| (harness.clone(), parent.clone()))
        })
    }

    /// Whether a session of the harness keeps its process running: one watched, or with something
    /// under way. A session held open after its last watcher left does not.
    pub(crate) fn holds(&self, harness: &HarnessId) -> bool {
        self.any_of(harness, |live| !live.unneeded())
    }

    /// Whether a session of the harness needs its process as it is: one with something under way.
    pub(crate) fn works(&self, harness: &HarnessId) -> bool {
        self.any_of(harness, Live::works)
    }

    fn any_of(&self, harness: &HarnessId, is: impl Fn(&Live) -> bool) -> bool {
        (self.by_harness.get(harness))
            .is_some_and(|ids| ids.values().filter_map(|id| self.by_id.get(id)).any(is))
    }

    /// Whether any session has a turn running, work beside one or a question waiting: what a
    /// retiring daemon waits out (D6).
    pub(crate) fn turning(&self) -> bool {
        self.by_id
            .values()
            .any(|live| live.busy() || !live.asks.is_empty())
    }

    /// The sessions with no turn yet, which may still move, in another harness than `harness`.
    pub(crate) fn switchable_besides(&self, harness: &HarnessId) -> Vec<SessionId> {
        self.by_id
            .iter()
            .filter(|(_, live)| live.switchable && live.harness != *harness)
            .map(|(id, _)| id.clone())
            .collect()
    }

    /// The sessions of one harness.
    pub(crate) fn in_harness(&self, harness: &HarnessId) -> Vec<SessionId> {
        let mut ids: Vec<SessionId> = self
            .by_harness
            .get(harness)
            .map_or_else(Vec::new, |entries| entries.values().cloned().collect());
        ids.sort();
        ids
    }
}
