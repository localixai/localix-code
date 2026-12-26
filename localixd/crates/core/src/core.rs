//! The core's one state machine: [`Core::on`] routes each input to the machine it is for, through
//! the access gate for a client's request, delivers what the machines raised to every machine,
//! and hands back the effects in order.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;

use crate::access::{self, Access, Gate, HoldId};
use crate::account::Account;
use crate::auth::Auth;
use crate::computer::Computer;
use crate::daemon::Daemon;
use crate::files::Files;
use crate::git::Git;
use crate::host::Host;
use crate::index::Index;
use crate::input::{ClientEvent, Input};
use crate::io::WatchEvent;
use crate::machine::{Caller, Machine, Reply, Waiting};
use crate::models::Models;
use crate::prefs::Prefs;
use crate::projects::Projects;
use crate::protocol::Protocol;
use crate::queue::Queues;
use crate::route::{Call, Note};
use crate::screens::Screens;
use crate::sessions::Sessions;
use crate::terminals::Terminals;
use crate::usage::Usage;
use crate::work::Work;
use crate::world::{Dest, World};
use crate::{Boot, ConnId, Effect, Level, Log, Peer, harnesses};

mod builders;
mod families;
mod grants;
mod harness_events;
mod told;

/// The daemon's state, and the one place it changes.
#[derive(Debug)]
pub struct Core {
    world: World,
    protocol: Protocol,
    sessions: Sessions,
    queues: Queues,
    index: Index,
    access: Access,
    files: Files,
    git: Git,
    host: Host,
    auth: Auth,
    usage: Usage,
    terminals: Terminals,
    models: Models,
    prefs: Prefs,
    work: Work,
    computer: Box<Computer>,
    projects: Projects,
    daemon: Daemon,
    account: Account,
    screens: Screens,
    held: BTreeMap<HoldId, (Caller, Call)>,
    /// [`Input::Retire`] was heard: the daemon shuts down once no turn is in flight (D6), no
    /// queue goes on and no terminal runs a program.
    retiring: bool,
    exited: bool,
}

impl Core {
    /// A core with nothing open.
    #[must_use]
    pub fn new(boot: Boot) -> Self {
        let sessions = Sessions::remembering(&boot.facts)
            .learning_in(boot.learn_in)
            .following(&boot.harnesses)
            .ruled(boot.rules, &boot.leftover);
        let pool =
            harnesses::Pool::new(boot.harnesses, boot.default_harness).idling(boot.harness_idle_ms);
        let mut world = World::new(boot.version, pool, boot.seed, boot.wall_ms);
        world.paths = boot.access.paths;
        world.asides = boot.asides.into_iter().collect();
        Self {
            world,
            protocol: Protocol::default(),
            sessions,
            queues: Queues::default(),
            index: Index::default().seeded(&boot.listed),
            access: Access::new(boot.access.clone()),
            files: Files::default(),
            git: Git,
            host: Host::new(boot.access.home.clone()).reading(boot.access.paths),
            auth: Auth,
            usage: Usage::new(boot.limits).remembering(&boot.facts),
            terminals: Terminals::default(),
            models: Models::default(),
            prefs: Prefs::default(),
            work: Work::default(),
            computer: Box::default(),
            projects: Projects::default(),
            daemon: Daemon::default(),
            account: Account,
            screens: Screens::default(),
            held: BTreeMap::new(),
            retiring: false,
            exited: false,
        }
    }

    /// Takes one input at `now` and gives what follows from it, in order. The buffer is the
    /// core's own and reused (mem-reuse-collections): take every effect before the next input.
    pub fn on(&mut self, now: Now, input: Input) -> std::vec::Drain<'_, Effect> {
        self.world.now = self.world.now.max(now);
        self.step(input);
        self.settle_events();
        // A restart is asked by a person who waits for it: no queue goes on under it. A daemon whose
        // program was replaced has until its work is done, and what waits in a queue is part of it.
        self.settle_queues(self.daemon.restarting());
        // Either ends once the step left no turn in flight and none of a queue to come; never twice.
        // Nobody asked a retiring one to end, so it waits for the terminals' programs too.
        let leaving = self.daemon.restarting() || self.retiring && self.terminals.running() == 0;
        let waited = self.sessions.turning() || self.queues.sending();
        if leaving && !self.world.shutting_down() && !waited {
            self.world.shut_down();
            self.settle_events();
        }
        // A process whose harness was upgraded gives way once nothing works in it, and what the
        // new build offers is learned.
        let sessions = &self.sessions;
        if self
            .world
            .let_superseded_go(|harness| sessions.works(harness))
        {
            self.settle_events();
            self.sessions.learn_next(&mut self.world);
            self.settle_events();
        }
        // After the step and all it raised: each ready harness nothing holds gets its idle stop.
        let sessions = &self.sessions;
        self.world.settle_idle(|harness| sessions.holds(harness));
        // And the harnesses' checks and install folders, as the step left the pool and peers.
        self.host.settle(&mut self.world);
        if self.world.ended() && !self.exited {
            self.exited = true;
            self.world.out.push(Effect::Exit);
        }
        self.world.out.drain(..)
    }

    /// Delivers every event the step raised to every machine, failing first what was asked of a
    /// process let go.
    fn settle_events(&mut self) {
        loop {
            // What was asked of a process let go this step fails before the events are told.
            let failing = std::mem::take(&mut self.world.failing);
            for (waiting, error) in failing {
                self.route_reply(waiting, Reply::Rpc(Err(error)));
            }
            let Some(event) = self.world.events.pop_front() else {
                if self.world.failing.is_empty() {
                    break;
                }
                continue;
            };
            self.deliver(&event);
        }
    }

    /// The queues go on with how the step left each session: a prompt goes once no turn runs, and
    /// none while the daemon is `leaving`.
    fn settle_queues(&mut self, leaving: bool) {
        loop {
            let sessions = &self.sessions;
            let running = |id: &SessionId| sessions.place(id).is_some_and(|place| place.running);
            if !self.queues.settle(&mut self.world, leaving, running) {
                break;
            }
            self.settle_events();
        }
    }

    /// The next moment something is due, for the shell's one timer; none, no timer.
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        self.world.deadlines.next()
    }

    /// The shared part, to read (tests, the simulation's invariants).
    #[must_use]
    pub const fn world(&self) -> &World {
        &self.world
    }

    /// Whether the daemon ends to run its program again in place (`_ai.localix/daemon/restart`):
    /// the shell reads it once the core has said [`Effect::Exit`].
    #[must_use]
    pub const fn restarting(&self) -> bool {
        self.daemon.restarting()
    }

    /// Whether the daemon ends because its program was replaced ([`Input::Retire`]), and no stop
    /// was asked: read as [`Core::restarting`] is.
    #[must_use]
    pub const fn retired(&self) -> bool {
        self.retiring
    }

    /// The sessions, to read.
    #[must_use]
    pub const fn sessions(&self) -> &Sessions {
        &self.sessions
    }

    fn step(&mut self, input: Input) {
        match input {
            Input::Client(conn, event) => self.client(conn, event),
            Input::Harness(conn, event) => self.harness(conn, event),
            Input::Store(ask, answer) => self.reply(ask, Reply::Store(answer)),
            Input::Read(ask, answer) => self.reply(ask, Reply::Read(answer)),
            Input::Git(ask, answer) => self.reply(ask, Reply::Git(answer)),
            Input::Watch(WatchEvent::Files(change)) => self.files.watched(&mut self.world, &change),
            Input::Watch(WatchEvent::Install { place }) => self.host.installed(&place),
            Input::Started { path } => self.host.started(path),
            Input::Path { path } => self.host.path_read(path),
            Input::Preparing(preparing) => self.host.preparing(&mut self.world, preparing),
            Input::Grants(grants) => self.regranted(&grants),
            Input::Terminal(id, event) => self.terminals.heard(&mut self.world, &id, event),
            Input::Computer(event) => self.computer.heard(&mut self.world, event),
            Input::Mcp(call) => self.sessions.mcp(&mut self.world, call),
            Input::Due => {
                while let Some(due) = self.world.deadlines.take_due(self.world.now) {
                    self.due(due);
                }
            }
            Input::Shutdown => {
                self.daemon.forget_restart(&mut self.world);
                self.retiring = false;
                self.world.shut_down();
            }
            Input::Logged { lines, missed } => self.daemon.logged(&mut self.world, &lines, missed),
            Input::Retire => {
                self.world.log(
                    Log::new(Level::Info, "daemon.retiring")
                        .with("turning", self.sessions.turning()),
                );
                // A stop asked first has the last word.
                self.retiring |= !self.world.shutting_down();
            }
            // Only an `Effect::Devices` is answered so, and its ask waits on access alone.
            Input::Devices(ask, answer) => {
                if let Some(asked) = self.world.asks.remove(&ask)
                    && let Waiting::Access(access::Waiting::Devices(waiting)) = asked.waiting
                {
                    Access::devices_back(&mut self.world, waiting, answer);
                }
            }
            Input::Account(ask, answer) => {
                if let Some(asked) = self.world.asks.remove(&ask)
                    && let Waiting::Account(waiting) = asked.waiting
                {
                    Account::back(&mut self.world, waiting, answer);
                }
            }
            Input::ScreensComing(received, size) => {
                self.screens.coming(&mut self.world, received, size);
            }
            Input::Screens(ask, answer) => self.screens_back(ask, answer),
            Input::AccountChanged(snapshot) => Account::changed(&mut self.world, &snapshot),
            Input::TrustChanged(state) => Account::trust_changed(&mut self.world, &state),
            Input::TrustRequest(note) => Account::trust_request(&mut self.world, &note),
        }
    }

    fn client(&mut self, conn: ConnId, event: ClientEvent) {
        match event {
            ClientEvent::Opened(grant) => self.world.peers.open(conn, *grant),
            ClientEvent::Request { req, call } => match call {
                Ok(call) => self.call(Caller { conn, req }, call),
                Err(error) => self.world.answer(conn, req, Err(error)),
            },
            ClientEvent::Notified(Ok(note)) => match note {
                Note::Sessions(note) => self.sessions.note(&mut self.world, conn, note),
                Note::Cancel(cancel) => {
                    if let Some(req) = cancel.req() {
                        self.world.cancel_passed(Caller { conn, req });
                    }
                }
            },
            ClientEvent::Notified(Err(error)) => self.unparsed("client", &error),
            ClientEvent::Ignored => {}
            ClientEvent::Answered { ask, result } => {
                if self
                    .world
                    .asks
                    .get(&ask)
                    .is_some_and(|asked| asked.to == Dest::Client(conn))
                {
                    self.reply(ask, Reply::Rpc(result));
                }
            }
            ClientEvent::Closed => {
                if !self.world.peers.close(conn) {
                    return;
                }
                for (_, waiting) in self.world.asks_to(Dest::Client(conn)) {
                    self.route_reply(waiting, Reply::Rpc(Err(gone("the client"))));
                }
                self.world.withdraw_passed(conn);
                self.left(conn);
            }
        }
    }

    /// A client's request: `initialize` first, then the gate, then its family.
    fn call(&mut self, from: Caller, call: Call) {
        let initialized = self
            .world
            .peers
            .get(from.conn)
            .is_some_and(Peer::initialized);
        if !initialized && !matches!(call, Call::Protocol(_)) {
            let error = Error::invalid_request().data("initialize first");
            return self.world.answer(from.conn, from.req, Err(error));
        }
        match self.access.gate(&mut self.world, from, &call) {
            Gate::Pass => self.dispatch(from, call),
            Gate::Refuse(error) => self.world.answer(from.conn, from.req, Err(error)),
            Gate::Hold(hold) => {
                if let Call::Files(call) = &call {
                    self.files.arrived(from, call);
                }
                self.held.insert(hold, (from, call));
            }
        }
    }

    fn unparsed(&mut self, from: &'static str, error: &Error) {
        self.world.log(
            Log::new(Level::Warn, "core.notification_unparsed")
                .with("from", from)
                .with("code", i32::from(error.code)),
        );
    }
}

/// The error a request in flight is failed with when its peer is gone.
fn gone(peer: &str) -> Error {
    Error::internal_error().data(format!("{peer} is gone"))
}
