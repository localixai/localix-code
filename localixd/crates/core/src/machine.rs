//! How the core is put together: one [`Machine`] per concern, each with its own slice of calls,
//! of what it waits for, of due moments and of events, routed by the core (`core.rs`) and acting
//! only through the [`World`](crate::World) it is lent for one step. A family never names
//! another's state: what one learns that another needs is an [`Event`], delivered to every
//! machine after the step that raised it.
//!
//! The registries below are the one place each family's slice is named; a family changes its
//! own types in its own module and never these lines.

use localixd_contracts::access::Capability;
use localixd_contracts::acp::Error;
use localixd_contracts::frame::ReqId;
use serde_json::Value;

use crate::input::StoreAnswer;
use crate::io::{GitAnswer, ReadAnswer};
use crate::{
    ConnId, HarnessConn, World, access, account, auth, bridge, computer, daemon, files, git,
    harnesses, host, index, models, prefs, projects, queue, screens, sessions, terminals, usage,
    work,
};

/// Who sent a client request: its connection and the adapter's number for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Caller {
    /// The connection.
    pub conn: ConnId,
    /// The request.
    pub req: ReqId,
}

/// Who sent a harness request: the process's connection and the adapter's number for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct HarnessCaller {
    /// The harness process's connection.
    pub conn: HarnessConn,
    /// The request.
    pub req: ReqId,
}

/// Where a live session runs, as the core tells one family of another's session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    /// Its folder.
    pub cwd: String,
    /// Its harness.
    pub harness: localixd_contracts::ids::HarnessId,
    /// Whether a turn of it runs, or its harness has a prompt it did not answer yet.
    pub running: bool,
}

/// The answer to something a machine asked, by where it was asked.
#[derive(Debug, PartialEq)]
pub enum Reply {
    /// A client's or a harness's answer to a request (or the error for a connection gone).
    Rpc(Result<Value, Error>),
    /// The store's.
    Store(StoreAnswer),
    /// A bounded read's.
    Read(ReadAnswer),
    /// Git's.
    Git(GitAnswer),
}

/// One concern of the core: sessions, the index, access, the harness pool.
pub trait Machine {
    /// The client requests it serves (its slice of [`Call`](crate::route::Call)).
    type Call;
    /// The client notifications it takes.
    type Note;
    /// What it waits for on a request it sent: the rest of its work once the answer comes.
    type Waiting;
    /// What it keeps due.
    type Due;
    /// The harness requests it serves (its slice of [`HarnessCall`](crate::route::HarnessCall)).
    type HarnessCall;
    /// The harness notifications it takes.
    type HarnessNote;

    /// A client's request, after the access gate let it through. It is answered exactly once,
    /// now or later, with [`World::answer`].
    fn call(&mut self, world: &mut World, from: Caller, call: Self::Call);

    /// A client's notification.
    fn note(&mut self, world: &mut World, conn: ConnId, note: Self::Note);

    /// A harness's request on the process `from`; answered exactly once with
    /// [`World::answer_harness`].
    fn harness_call(&mut self, world: &mut World, from: HarnessCaller, call: Self::HarnessCall);

    /// A harness's notification on the process `conn`.
    fn harness_note(&mut self, world: &mut World, conn: HarnessConn, note: Self::HarnessNote);

    /// The answer to something it asked.
    fn answered(&mut self, world: &mut World, waiting: Self::Waiting, reply: Reply);

    /// A moment it armed has come.
    fn due(&mut self, world: &mut World, due: Self::Due);

    /// Something another machine (or it) raised in the step before.
    fn event(&mut self, world: &mut World, event: &Event);

    /// A client's connection closed; the core has already failed what was asked of it.
    fn closed(&mut self, world: &mut World, conn: ConnId);
}

/// A slot of a family's not filled yet (its waits, its due moments, its events): a type with a
/// private field, so no value of it is ever made; the family replaces its alias with its own enum.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Unfilled(());

/// What a request the core sent waits for, by family.
#[derive(Debug, Clone, PartialEq)]
pub enum Waiting {
    /// The harness pool's (a harness's `initialize`).
    Pool(harnesses::Waiting),
    /// The sessions'.
    Sessions(sessions::Waiting),
    /// The MCP bridge's (a client's answer to a call relayed to its server).
    Bridge(bridge::Relay),
    /// The index's.
    Index(index::Waiting),
    /// Access's.
    Access(access::Waiting),
    /// The files family's (a root's real path, a call the shell makes).
    Files(files::Waiting),
    /// The git family's.
    Git(git::Waiting),
    /// The host family's (the machine's facts).
    Host(host::Waiting),
    /// The sign-in family's (a harness's answer to a client's call).
    Auth(auth::Waiting),
    /// Usage's (a harness's program asked, its windows kept).
    Usage(usage::Waiting),
    /// The terminals' (a terminal's folder read before it opens).
    Terminals(terminals::Waiting),
    /// The starred models' (the store keeping a change).
    Models(models::Waiting),
    /// The settings' (the store keeping a change).
    Prefs(prefs::Waiting),
    /// The work's.
    Work(work::Waiting),
    /// The projects' (a folder's root read, the store keeping a change).
    Projects(projects::Waiting),
    /// The daemon's own (its facts, its log read).
    Daemon(daemon::Waiting),
    /// The account's (the keeper's answer to a client's call).
    Account(account::Waiting),
    /// The devices' (their keeper's answer to a client's call).
    Screens(screens::Waiting),
    /// The sessions' queues' (the store keeping a change).
    Queue(queue::Waiting),
}

impl Waiting {
    /// The client a request to a harness was made for, and what its device needs to be put a
    /// question tied to that request (`sessions/tied.rs`): a sign-in call passed through needs
    /// `agents.login`, a session's call passed through `sessions.approve`. None for a request the
    /// daemon makes for itself or for many clients.
    #[must_use]
    pub(crate) fn for_client(&self) -> Option<(Caller, Capability)> {
        match self {
            Self::Auth(auth::Waiting::Forward(from) | auth::Waiting::Signs { from, .. }) => {
                Some((*from, Capability::AgentsLogin))
            }
            Self::Sessions(waiting) => waiting
                .passed_for()
                .map(|from| (from, Capability::SessionsApprove)),
            Self::Pool(_)
            | Self::Bridge(_)
            | Self::Index(_)
            | Self::Access(_)
            | Self::Files(_)
            | Self::Git(_)
            | Self::Host(_)
            | Self::Usage(_)
            | Self::Terminals(_)
            | Self::Models(_)
            | Self::Prefs(_)
            | Self::Work(_)
            | Self::Projects(_)
            | Self::Daemon(_)
            | Self::Account(_)
            | Self::Screens(_)
            | Self::Queue(_) => None,
        }
    }

    /// The client's call a request to a harness passes through as it is, which that client's
    /// `$/cancel_request` (or its leaving) withdraws from the harness (`cancel.rs`): the family
    /// keeps nothing of its own for it, so dropping its wait loses nothing. A session's call
    /// passed through is not one: its answer is the sessions' to finish (their state, a turn
    /// that only `session/cancel` ends, D6).
    #[must_use]
    pub(crate) const fn passed_through(&self) -> Option<Caller> {
        match self {
            Self::Auth(auth::Waiting::Forward(from) | auth::Waiting::Signs { from, .. }) => {
                Some(*from)
            }
            Self::Pool(_)
            | Self::Sessions(_)
            | Self::Bridge(_)
            | Self::Index(_)
            | Self::Access(_)
            | Self::Files(_)
            | Self::Git(_)
            | Self::Host(_)
            | Self::Usage(_)
            | Self::Terminals(_)
            | Self::Models(_)
            | Self::Prefs(_)
            | Self::Work(_)
            | Self::Projects(_)
            | Self::Daemon(_)
            | Self::Account(_)
            | Self::Screens(_)
            | Self::Queue(_) => None,
        }
    }
}

/// What is due, by family.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The harness pool's.
    Pool(harnesses::Due),
    /// The sessions'.
    Sessions(sessions::Due),
    /// The MCP bridge's (a relayed call waited as long as it may).
    Bridge(bridge::Relay),
    /// The index's.
    Index(index::Due),
    /// Access's.
    Access(access::Due),
    /// The files family's (a change that waits its turn, or runs).
    Files(files::Due),
    /// Usage's (its windows' nearest reset).
    Usage(usage::Due),
    /// The terminals' (their viewers' next frames).
    Terminals(terminals::Due),
    /// The daemon's own (a restart's wait for the turns in flight).
    Daemon(daemon::Due),
    /// Using the computer's (a permit's start deadline and last moment).
    Computer(computer::Due),
}

/// What one machine raised for the others, by the family that raised it.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The harness pool's (a harness ready, ended, refused).
    Pool(harnesses::Event),
    /// The sessions' (a session made, opened, closed).
    Sessions(sessions::Event),
    /// The index's.
    Index(index::Event),
    /// Access's (a held call let through or refused, a grant changed).
    Access(access::Event),
    /// A client said `initialize` and was answered: it may hear notifications from now on.
    Peer(ConnId),
    /// Sign-in's (a harness signed in or out through the daemon).
    Auth(auth::Event),
    /// The projects' (a root warm, or warm no more).
    Projects(projects::Event),
    /// The sessions' queues' (a prompt that goes, a turn to stop, a queue changed).
    Queue(queue::Event),
}
