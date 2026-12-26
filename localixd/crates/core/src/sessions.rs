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
//! (`held.rs`). Nothing here waits on a period (E5): every wait is one of the moments [`Due`] names.

mod announced;
#[cfg(test)]
mod announced_props;
mod asks;
mod book;
mod call;
mod cancelled;
mod close;
mod commands;
mod delete;
mod elicit;
pub(crate) mod event;
mod feed;
mod folder;
mod fresh;
mod held;
mod held_at;
mod initial;
mod kinds;
mod learning;
mod let_go;
mod light;
mod live;
mod made;
mod merge;
mod moves;
mod narrowed;
mod note;
mod open;
mod opening;
mod options;
mod options_of;
mod outside;
mod page;
mod passed;
mod picker;
mod places;
mod pool;
mod prompt;
mod prompt_keys;
mod queued;
mod read_back;
mod recorded;
mod remade;
mod remembered;
mod replay;
mod replies;
mod routing;
mod rules;
mod spare;
mod step;
mod stream;
mod streams;
mod subagents;
mod system;
mod tail;
mod tied;
mod titles;
mod turn_state;
mod turns;
mod wait;

#[cfg(test)]
mod budget_tests;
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
use serde_json::Value;

pub use call::{Call, HarnessCall, HarnessNote, Note, Update};
pub use event::Event;
pub use made::Making;
pub use opening::OPEN_MS;
pub use outside::OWN_WRITES_MS;
pub use rules::{Match, Rules, Subagents};
pub use turn_state::Shown;

use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, World, auth, index};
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

/// What the sessions keep due, each one moment at most.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// Text chunks waiting to go as one (`merge.rs`).
    Merge,
    /// The harness learned before any session took too long (`learning.rs`).
    Learn,
    /// A session opening waited longer than [`OPEN_MS`] without progress (`opening.rs`, S6).
    Open,
    /// A session's file is to be printed: the daemon's own work in it went quiet (`outside.rs`).
    Settle,
}

/// The sessions' machine.
#[derive(Debug, Default)]
pub struct Sessions {
    live: Table,
    streams: Streams,
    mergers: BTreeMap<SessionId, Merger>,
    /// The openings that wait for their harness to start and say whether it reads a session back
    /// (`read_back.rs`).
    starting: BTreeSet<SessionId>,
    prompts: PromptKeys,
    held: Held,
    /// The sessions each connection watches.
    watching: BTreeMap<ConnId, BTreeSet<SessionId>>,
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
    /// The harnesses whose session files are compared at use: their sessions are held when left.
    follows: BTreeSet<HarnessId>,
    /// What is seen of each session's file (`outside.rs`).
    seen: BTreeMap<SessionId, outside::Seen>,
    /// The processes to be stopped as idle once their sessions' files were compared
    /// (`let_go.rs`).
    stopping: BTreeMap<HarnessConn, let_go::Stopping>,
    /// What each harness's definition says the sessions read by path (`rules.rs`).
    rules: BTreeMap<HarnessId, Rules>,
    /// The MCP bridge: the client's own (`acp`) servers each harness reaches (`bridge.rs`).
    pub(crate) bridge: crate::bridge::Bridge,
    /// Each session's queue as it was last told (`queued.rs`).
    queued: queued::Queued,
    /// Deadlines for session openings waiting on a harness answer (`opening.rs`, S6).
    opening: BTreeMap<SessionId, opening::Opening>,
    /// The system sessions to be deleted in each harness as it is next ready (`system.rs`).
    leftover: system::Leftovers,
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

    /// Whether a session of `harness` works in its process now (a turn, work beside one, a
    /// question, an opening): one only watched does not.
    pub(crate) fn works(&self, harness: &HarnessId) -> bool {
        self.live.works(harness)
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
            machine::Event::Auth(auth::Event::Signed(harness)) => self.signed(world, harness),
            machine::Event::Queue(event) => queued::heard(self, world, event),
            machine::Event::Sessions(_)
            | machine::Event::Access(_)
            | machine::Event::Peer(_)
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
            Call::Prompt(request, raw) => {
                let id = ours(&request.session_id);
                let prompt = prompt::Prompt::of(world, from, &request, raw);
                self.prompt(world, &id, prompt);
            }
            Call::Close(request) => self.close(world, from, &ours(&request.session_id)),
            Call::Configure(request, raw) => {
                self.configure(world, from, ours(&request.session_id), raw);
            }
            Call::Delete(request) => self.delete(world, from, &ours(&request.session_id)),
            Call::History(request) => self.history(world, from, &request),
            Call::Step(request) => self.step(world, from, &request),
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
            Call::BrowserServe(serve) => self.bridge.browser_serve(world, from, serve),
            Call::BrowserCall(call) => self.bridge.browser_call(world, from, *call),
        }
    }

    fn note(&mut self, world: &mut World, conn: ConnId, note: Note) {
        match note {
            Note::Cancel(cancel) => self.cancel_said(world, conn, &cancel),
        }
    }

    fn harness_call(&mut self, world: &mut World, from: HarnessCaller, call: HarnessCall) {
        match call {
            HarnessCall::Permission(raw) => self.permission(world, from, raw),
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
            Due::Open => self.open_due(world),
            Due::Settle => self.settle_due(world),
        }
    }

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        self.heard(world, event);
    }

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        for id in self.watching.remove(&conn).unwrap_or_default() {
            self.leave(world, &id, conn);
            system::unwatched(self, world, &id);
        }
        system::discard_of(self, world, conn);
        self.closed.remove(&conn);
        self.bridge.browser_closed(world, conn);
        self.bridge.closed(conn);
    }
}

/// The daemon's id a client named, as the ACP type carries it.
fn ours(id: &localixd_contracts::acp::SessionId) -> SessionId {
    SessionId::new(id.0.to_string())
}
