//! Sessions: the daemon's sessions over its harnesses', their streams and the clients that watch
//! them.
//!
//! One session, many clients: every update its harness sends is merged (`merge.rs`), placed
//! (`places.rs`), numbered and kept in the session's stream (`stream.rs`), then sent to every
//! watcher in one step, so a client that joins between two updates gets each once, in order
//! (`feed.rs`). A client opens a session from where it is (`open.rs`): after its cursor, from
//! the book the stream keeps (`book.rs`, whole or its newest turns, `tail.rs`), or by the
//! harness replaying the history to it alone. A prompt sent again with its key is not run again
//! (`prompt_keys.rs`); a session nobody watches stays open in its harness within a count
//! (`held.rs`). Nothing here waits on a period (E5): the one due moment is a chunk's merge.

mod asks;
mod book;
mod bridge;
mod bridge_calls;
mod bridge_rpc;
mod browser;
mod call;
mod close;
mod commands;
mod delete;
mod elicit;
mod feed;
mod folder;
mod held;
mod held_at;
mod initial;
mod kinds;
mod learning;
mod live;
mod lru;
mod made;
mod merge;
mod moves;
mod narrowed;
mod open;
mod opening;
mod options;
mod options_of;
mod outside;
mod passed;
mod picker;
mod places;
mod pool;
mod prompt_keys;
mod remade;
mod replay;
mod replies;
mod routing;
mod rules;
mod spare;
mod stream;
mod streams;
mod subagents;
mod tail;
mod tied;
mod titles;
mod turn_state;
mod turns;
mod wait;

#[cfg(test)]
mod events_fakes;
#[cfg(test)]
mod events_tests;
#[cfg(test)]
mod props;
#[cfg(test)]
mod stream_tests;
#[cfg(test)]
mod subagent_props;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::time::Now;
use serde_json::Value;

/// The bridge's servers a harness is sent, by what it advertised (the pool's sends).
pub(crate) use bridge::for_harness;
pub use bridge_calls::{MCP_CALL_WITHIN_MS, MOST_MCP_CALLS, Relay};
pub use call::{Call, HarnessCall, HarnessNote, Note, Update};
pub use made::Making;
pub use opening::OPEN_MS;
pub use outside::OWN_WRITES_MS;
pub use rules::{Match, Rules, Subagents};
/// A fresh epoch for a stream, the session list's too.
pub(crate) use streams::epoch_of;
pub use turn_state::Shown;

use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, World, index};
use asks::Asks;
use commands::Commands;
use folder::Then;
use held::Held;
use live::Table;
use merge::Merger;
use picker::Learned;
use prompt_keys::PromptKeys;
use streams::Streams;
use wait::Wait;

/// What the sessions wait for: the rest of a request once a harness, the store or a client
/// answers.
#[derive(Debug, Clone, PartialEq)]
pub struct Waiting(Wait);

impl Waiting {
    /// The client a call passed to a harness under its session was made for (`passed.rs`).
    pub(crate) const fn passed_for(&self) -> Option<Caller> {
        if let Wait::Passed { from } = &self.0 {
            Some(*from)
        } else {
            None
        }
    }
}

/// What the sessions keep due: the moment the oldest chunk waiting to be merged must go.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// Text chunks waiting to go as one (`merge.rs`).
    Merge,
    /// The harness learned before any session took too long (`learning.rs`).
    Learn,
    /// A call relayed to a client's MCP server waited as long as it may (`bridge_calls.rs`).
    Mcp(Relay),
    /// A session opening waited longer than [`OPEN_MS`] without progress (`opening.rs`, S6).
    Open,
}

/// What the sessions tell the other machines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A session was made in a harness and has the daemon's id; its `session/new` is answered
    /// once the list has it (`index::Event::Listed`). Raised again, with the same id, when a
    /// session with no turn yet moved to another harness (`moves.rs`).
    Created {
        /// The daemon's id.
        session: SessionId,
        /// Its harness.
        harness: HarnessId,
        /// The harness's own id of it.
        harness_session: String,
        /// The folder, as the client gave it.
        cwd: String,
        /// A client's `session/new`, or the same session raised again.
        making: Making,
    },
    /// The turn as a list shows it changed: an edge, never a repeat.
    Turned {
        /// The session.
        session: SessionId,
        /// Its turn now.
        shown: Shown,
        /// When, on the core's clock.
        at: Now,
    },
    /// The harness gave a live session a title.
    Titled {
        /// The session.
        session: SessionId,
        /// The title.
        title: String,
    },
    /// A session was deleted in its harness and forgotten.
    Deleted {
        /// The daemon's id.
        session: SessionId,
        /// Its harness.
        harness: HarnessId,
        /// The harness's own id of it.
        harness_session: String,
        /// Its folder.
        cwd: String,
    },
}

/// The sessions' machine.
#[derive(Debug, Default)]
pub struct Sessions {
    live: Table,
    streams: Streams,
    mergers: BTreeMap<SessionId, Merger>,
    prompts: PromptKeys,
    held: Held,
    /// Where each connection is in each session it watches: the last update it was sent.
    watching: BTreeMap<ConnId, BTreeMap<SessionId, u64>>,
    /// Sessions a connection closed: unknown to it until it resumes them.
    closed: BTreeMap<ConnId, BTreeSet<SessionId>>,
    learned: Learned,
    /// Each harness's options learned before any session (`learning.rs`).
    learning: learning::Learning,
    /// Each harness's slash commands as last offered, per folder (`commands.rs`).
    commands: Commands,
    /// The session each harness keeps made ahead for the next new chat (`spare.rs`).
    spares: spare::Spares,
    /// `session/new` answers held until the list has the session, so it is told first.
    announcing: BTreeMap<SessionId, (Caller, Value)>,
    /// `session_info_update`s held until the list has their new title, so it is told first.
    retitling: BTreeMap<SessionId, Value>,
    asks: Asks,
    /// The harnesses whose session files are followed: their sessions are held when left.
    follows: BTreeSet<HarnessId>,
    /// What is seen of each live session's file (`outside.rs`).
    seen: BTreeMap<SessionId, outside::Seen>,
    /// What each harness's definition says the sessions read by path (`rules.rs`).
    rules: BTreeMap<HarnessId, Rules>,
    /// The MCP bridge: the client's own (`acp`) servers each harness reaches (`bridge.rs`).
    bridge: bridge::Bridge,
    /// Deadlines for session openings waiting on a harness answer (`opening.rs`, S6).
    opening: BTreeMap<SessionId, opening::Opening>,
}

impl Sessions {
    /// How many sessions the daemon serves now.
    #[must_use]
    pub fn len(&self) -> usize {
        self.live.len()
    }

    /// Whether it serves none.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.live.len() == 0
    }

    /// The connections watching a session, in order (tests, the simulation's invariants).
    #[must_use]
    pub fn watchers(&self, session: &SessionId) -> Vec<ConnId> {
        self.live
            .get(session)
            .map_or_default(|live| live.peers.iter().copied().collect())
    }

    /// Whether a session of `harness` keeps its process running: the idle stop waits for none to.
    #[must_use]
    pub fn holds(&self, harness: &HarnessId) -> bool {
        self.live.holds(harness) || self.spares.holds(harness)
    }

    /// Whether any session has a turn running, work beside one or a question waiting.
    #[must_use]
    pub fn turning(&self) -> bool {
        self.live.turning()
    }

    /// How many `session/new` answers wait for the list (zero after every input).
    #[must_use]
    pub fn announcing(&self) -> usize {
        self.announcing.len()
    }

    /// The bytes every session's stream keeps.
    #[must_use]
    pub const fn stream_bytes(&self) -> usize {
        self.streams.total_bytes()
    }

    fn heard(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Index(index::Event::Listed(id)) => {
                if let Some((from, answer)) = self.announcing.remove(id) {
                    world.answer(from.conn, from.req, Ok(answer));
                }
            }
            machine::Event::Index(index::Event::Renamed { session, title }) => {
                self.renamed(world, session, title);
            }
            machine::Event::Index(index::Event::Retitled(id)) => {
                if let Some(message) = self.retitling.remove(id) {
                    self.route(world, id, kinds::Kind::Info, message, false);
                }
            }
            machine::Event::Pool(event) => self.on_pool(world, event),
            machine::Event::Sessions(_)
            | machine::Event::Access(_)
            | machine::Event::Peer(_)
            | machine::Event::Auth(_)
            | machine::Event::Projects(_) => {}
        }
    }
}

impl Machine for Sessions {
    type Call = Call;
    type Note = Note;
    type Waiting = Waiting;
    type Due = Due;
    type HarnessCall = HarnessCall;
    type HarnessNote = HarnessNote;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::New(request) => Self::work_folder(world, from, Then::New(request)),
            Call::Resume(request) => Self::work_folder(world, from, Then::Resume(request)),
            Call::Prompt(request, raw) => self.prompt(world, from, &request, raw),
            Call::Close(request) => self.close(world, from, &ours(&request.session_id)),
            Call::Configure(request, raw) => self.configure(world, from, &request, raw),
            Call::Delete(request) => Self::delete(world, from, &ours(&request.session_id)),
            Call::History(request) => self.history(world, from, &request),
            Call::Options(request) => Self::work_folder(world, from, Then::Options(request)),
            Call::CancelTool(request, raw) => {
                self.pass(
                    world,
                    from,
                    ("tool_call/cancel", &ours(&request.session_id)),
                    raw,
                );
            }
            Call::CancelTerminal(request, raw) => {
                self.pass(
                    world,
                    from,
                    ("terminal/cancel", &ours(&request.session_id)),
                    raw,
                );
            }
            Call::BrowserServe(serve) => self.browser_serve(world, from, serve),
            Call::BrowserCall(call) => self.browser_call(world, from, *call),
        }
    }

    fn note(&mut self, world: &mut World, conn: ConnId, note: Note) {
        match note {
            Note::Cancel(cancel) => {
                let id = ours(&cancel.session_id);
                let child = cancel.session_id.0.as_ref();
                if self.live.get(&id).is_some() {
                    self.cancel(world, &id);
                } else if let Some(harness) = self.live.subagent_watched_by(child, conn) {
                    // A subagent's own session: its work stops, the session that started it goes on.
                    let params = serde_json::json!({ "sessionId": child });
                    world.notify_harness(&harness, "session/cancel", params);
                }
            }
        }
    }

    fn harness_call(&mut self, world: &mut World, from: HarnessCaller, call: HarnessCall) {
        match call {
            HarnessCall::Permission(_, raw) => self.permission(world, from, raw),
            HarnessCall::Elicitation(raw) => self.elicitation(world, from, raw),
        }
    }

    fn harness_note(&mut self, world: &mut World, conn: HarnessConn, note: HarnessNote) {
        match note {
            HarnessNote::Update(update) => self.update(world, conn, *update, None),
            HarnessNote::Complete(params) => self.completed(world, conn, &params),
        }
    }

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        self.reply(world, waiting.0, reply);
    }

    fn due(&mut self, world: &mut World, due: Due) {
        match due {
            Due::Merge => self.merge_due(world),
            Due::Learn => self.learn_due(world),
            Due::Mcp(call) => self.mcp_due(world, call),
            Due::Open => self.open_due(world),
        }
    }

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        self.heard(world, event);
    }

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        let watched: Vec<SessionId> = self
            .watching
            .remove(&conn)
            .map_or_default(|sessions| sessions.into_keys().collect());
        for id in watched {
            self.leave(world, &id, conn);
        }
        self.closed.remove(&conn);
        self.browser_closed(world, conn);
        self.bridge.closed(conn);
    }
}

/// The daemon's id a client named, as the ACP type carries it.
fn ours(id: &localixd_contracts::acp::SessionId) -> SessionId {
    SessionId::new(id.0.to_string())
}
