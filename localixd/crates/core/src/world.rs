//! What a machine is lent for one step: the moment, the effects it adds, the requests in flight
//! and what each waits for, the due moments, the events for the other machines, and the parts
//! every family reads (the connections and their grants, the harness pool). A machine acts only
//! through these calls; each makes the [`Effect`]s it stands for, so a family never builds a
//! frame's envelope or numbers a request itself.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use localixd_contracts::access::PathFlavor;
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, ReqId, ToHarness};
use localixd_contracts::ids::SessionId;
use localixd_contracts::time::{Now, Timestamp};
use serde_json::Value;

use crate::boundary;
use crate::clock::Deadlines;
use crate::effect::{Effect, Log, StoreCall};
use crate::harnesses::Pool;
use crate::ids::Ids;
use crate::io::{GitCall, ReadCall, WatchCall};
use crate::machine::{Due, Event, Waiting};
use crate::peers::Peers;
use crate::{ConnId, HarnessConn};

mod clients;
mod running;

pub(crate) use running::running;

/// Where a request in flight went, so the end of that peer fails it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Dest {
    Client(ConnId),
    Harness(HarnessConn),
    Store,
    /// The shell's bounded reads of this machine (`Effect::Read`).
    Machine,
}

/// A request in flight.
#[derive(Debug)]
pub(crate) struct Asked {
    pub(crate) waiting: Waiting,
    pub(crate) to: Dest,
}

/// The shared part of the core, lent to one machine at a time.
#[derive(Debug)]
pub struct World {
    pub(crate) now: Now,
    pub(crate) out: Vec<Effect>,
    pub(crate) deadlines: Deadlines<Due>,
    pub(crate) asks: BTreeMap<AskId, Asked>,
    next_ask: u64,
    pub(crate) events: VecDeque<Event>,
    /// Requests in flight to a process let go this step, each with what it fails with: the core
    /// routes each to what waits for it after the step (`Core::on`).
    pub(crate) failing: Vec<(Waiting, Error)>,
    pub(crate) peers: Peers,
    pub(crate) pool: Pool,
    pub(crate) ids: Ids,
    pub(crate) version: String,
    /// How this machine writes a path (`Boot::access`, the edge's word): what a folder a call
    /// names is read as.
    pub(crate) paths: PathFlavor,
    /// The wall clock at [`Now`] zero, in milliseconds since the Unix epoch (`Boot::wall_ms`).
    wall_ms: u64,
    /// Where the shell's MCP bridge listens, `http://127.0.0.1:<port>/mcp/<secret>`; none, no
    /// bridge, and no client is offered `acp` MCP servers (`Core::with_mcp_bridge`).
    pub(crate) mcp_bridge: Option<String>,
    /// The applications' own dialogs (`ai.localix/kind` `aside`, LXD-062), at most
    /// `store::ASIDES_MOST`: the sessions add each as it is made, the list leaves them out and
    /// takes one from here as it hears that it is deleted, and access keeps them to this machine.
    pub(crate) asides: BTreeSet<SessionId>,
}

impl World {
    pub(crate) fn new(version: String, pool: Pool, seed: u64, wall_ms: u64) -> Self {
        Self {
            now: Now::default(),
            out: Vec::with_capacity(64),
            deadlines: Deadlines::default(),
            asks: BTreeMap::new(),
            next_ask: 1,
            events: VecDeque::new(),
            failing: Vec::new(),
            peers: Peers::default(),
            pool,
            ids: Ids::new(seed),
            version,
            paths: PathFlavor::Posix,
            wall_ms,
            mcp_bridge: None,
            asides: BTreeSet::new(),
        }
    }

    /// The moment of this step.
    #[must_use]
    pub const fn now(&self) -> Now {
        self.now
    }

    /// The moment of this step on the wall clock, as the wire writes one (`updatedAt`): the one
    /// wall clock every machine uses, `Boot::wall_ms` plus [`World::now`]; none past the year
    /// 9999.
    #[must_use]
    pub fn wall(&self) -> Option<Timestamp> {
        Timestamp::from_unix_millis(self.wall_ms.saturating_add(self.now.as_millis()))
    }

    /// The same moment as [`World::wall`], in milliseconds since the Unix epoch: what
    /// `ai.localix/at` carries on every numbered session update.
    #[must_use]
    pub const fn wall_millis(&self) -> u64 {
        self.wall_ms.saturating_add(self.now.as_millis())
    }

    /// The moment the daemon started on the wall clock (`Boot::wall_ms`, the core's moment zero);
    /// none past the year 9999.
    #[must_use]
    pub fn started_at(&self) -> Option<Timestamp> {
        Timestamp::from_unix_millis(self.wall_ms)
    }

    /// The daemon's version, as `initialize` says it.
    #[must_use]
    pub fn version(&self) -> &str {
        &self.version
    }

    /// Where the MCP bridge listens, when there is one: what an `acp` server's `http` stand-in
    /// is addressed under.
    #[must_use]
    pub fn mcp_bridge(&self) -> Option<&str> {
        self.mcp_bridge.as_deref()
    }

    /// Answers a message posted to the MCP bridge.
    pub fn mcp_reply(&mut self, id: crate::io::McpCallId, reply: crate::io::McpReply) {
        self.out.push(Effect::Mcp(id, reply));
    }

    /// The client connections and their grants.
    #[must_use]
    pub const fn peers(&self) -> &Peers {
        &self.peers
    }

    /// The harnesses and their processes.
    #[must_use]
    pub const fn pool(&self) -> &Pool {
        &self.pool
    }

    /// The next of the run's seeded random numbers (stream epochs, short ids): the shell seeds
    /// it from the system's entropy, a simulation from its seed (V2).
    pub fn random(&mut self) -> u64 {
        self.ids.next()
    }

    /// Answers a harness's request.
    pub fn answer_harness(&mut self, conn: HarnessConn, req: ReqId, result: Result<Value, Error>) {
        self.send_harness(conn, ToHarness::Answer { req, result });
    }

    /// The one way a frame reaches a harness: through the `_meta` cut (D4), so no key of ours or
    /// a client's but the spec's trace keys reaches it, whichever family sent the frame.
    pub(crate) fn send_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        self.out
            .push(Effect::Harness(conn, boundary::to_harness(frame)));
    }

    /// Calls the store; its answer reaches the family `waiting` names.
    pub fn store(&mut self, call: StoreCall, waiting: Waiting) -> AskId {
        let ask = self.ask(waiting, Dest::Store);
        self.out.push(Effect::Store(ask, call));
        ask
    }

    /// Reads this machine (a folder's real path, the files calls); the answer reaches `waiting`.
    pub fn read(&mut self, call: ReadCall, waiting: Waiting) -> AskId {
        let ask = self.ask(waiting, Dest::Machine);
        self.out.push(Effect::Read(ask, call));
        ask
    }

    /// Asks git about a folder's repository (the git calls); the answer reaches `waiting`.
    pub fn git(&mut self, call: GitCall, waiting: Waiting) -> AskId {
        let ask = self.ask(waiting, Dest::Machine);
        self.out.push(Effect::Git(ask, call));
        ask
    }

    /// Keeps `due` due at `at` (in place of when it was due before).
    pub fn arm(&mut self, at: Now, due: Due) {
        self.deadlines.arm(at, due);
    }

    /// Forgets `due`; whether it was due.
    pub fn disarm(&mut self, due: &Due) -> bool {
        self.deadlines.disarm(due)
    }

    /// Keeps `due` due at `at`, or forgets it when there is no such moment: the one timer of what
    /// has several to wait for (E5).
    pub(crate) fn due_at(&mut self, due: Due, at: Option<Now>) {
        match at {
            Some(at) => self.arm(at, due),
            None => {
                self.disarm(&due);
            }
        }
    }

    /// Opens or closes a watch (the session index's outside changes).
    pub fn watch(&mut self, call: WatchCall) {
        self.out.push(Effect::Watch(call));
    }

    /// Keeps a root's search listing warm, lets it cool, or marks it to read again
    /// ([`ListingCall`](crate::io::ListingCall)).
    pub fn listing(&mut self, call: crate::io::ListingCall) {
        self.out.push(Effect::Listing(call));
    }

    /// Drives a terminal's PTY (`terminals`): what it says comes back as `Input::Terminal`.
    pub fn terminal(&mut self, call: crate::io::TerminalCall) {
        self.out.push(Effect::Terminal(call));
    }

    /// Raises an event for every machine, delivered after this step.
    pub fn emit(&mut self, event: Event) {
        self.events.push_back(event);
    }

    /// Writes a log line.
    pub fn log(&mut self, log: Log) {
        self.out.push(Effect::Log(log));
    }

    /// Numbers a request to `to` and keeps what it waits for.
    pub(crate) fn ask(&mut self, waiting: Waiting, to: Dest) -> AskId {
        let ask = AskId::new(self.next_ask);
        self.next_ask = self.next_ask.saturating_add(1);
        self.asks.insert(ask, Asked { waiting, to });
        ask
    }
}
