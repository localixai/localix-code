//! The real [`Executor`]: each effect of the core carried to its adapter. A client is an ACP
//! connection served by `localixd-acp` over the lines a transport made; a harness is a process
//! group from `localixd-process` whose pipes are lines driven by `localixd-acp`; the store runs on
//! a thread of its own (async-spawn-blocking). Every outcome comes back as mail.

use std::collections::BTreeMap;
use std::sync::Arc;

use localixd_acp::{Deliver, Inbound, ToClient, ToHarness};
use localixd_contracts::access::DeviceGrant;
use localixd_core::{ClientEvent, ConnId, Effect, HarnessConn, HarnessEvent, Input, TerminalEvent};
use localixd_transport::Lines as LinePair;
use tokio::sync::{Notify, mpsc, oneshot};
use tokio::task::JoinSet;

mod client;
mod harness;
mod lane;
mod owed;
mod revocations;
mod screens;
mod serving;
mod tasks;
mod terminals;
mod toward;
mod wire;

pub use toward::{LATEST, MOST_BEHIND, STANDS_STILL};

use crate::files::FilesLink;
use crate::git::GitShell;
use crate::log::Logger;
use crate::shell::{Arrived, Executor, Mail};
use crate::store::StoreLink;
use crate::watch::WatchLink;
use lane::Lane;
use revocations::Revocations;
use terminals::TerminalsLink;
use toward::Toward;

/// A client connection a listener accepted: its lines and its device's grant.
pub struct Accepted {
    /// Its lines.
    pub lines: LinePair,
    /// What its device may do.
    pub grant: DeviceGrant,
    /// Whether the daemon ends when it closes (`localixd acp --embedded`'s stdio).
    pub ends_daemon: bool,
    /// Told before the connection is closed for its device's revocation, so it closes `4403`
    /// (a link stream `revoked`, a listener's `this device was revoked`); none for stdio's.
    pub revoke: Option<oneshot::Sender<()>>,
    /// Told that some device's grant may have changed, for what the connection's transport keeps
    /// open by its device's grant beside the core (a link stream's ports); none for a listener's.
    pub regranted: Option<Arc<Notify>>,
    /// A listener's connection (the socket, the TCP port): a revocation's closes are said in
    /// `access.log` once per device, with how many closed (a link stream says its own).
    pub listener: bool,
}

impl std::fmt::Debug for Accepted {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Accepted")
            .field("device", &self.grant.device)
            .finish_non_exhaustive()
    }
}

/// The shell's mailbox, as the adapters send to it.
pub type Mailbox = mpsc::Sender<Mail<Accepted>>;

/// Hands a connection's frames to the shell as the wire carried them, tagged with the
/// connection: the shell speaks its version (`crate::versions`) before the core reads them.
#[derive(Clone)]
struct ToCore<C> {
    conn: C,
    mailbox: Mailbox,
}

impl Deliver for ToCore<ConnId> {
    async fn deliver(&self, frame: Inbound) -> bool {
        let frame = Arrived::Client(self.conn, frame);
        self.mailbox.send(Mail::Frame(frame)).await.is_ok()
    }
}

impl Deliver for ToCore<HarnessConn> {
    async fn deliver(&self, frame: Inbound) -> bool {
        let frame = Arrived::Harness(self.conn, frame);
        self.mailbox.send(Mail::Frame(frame)).await.is_ok()
    }
}

/// A harness process: what is said to it, and the word that stops it.
struct Harness {
    toward: Toward<ToHarness>,
    stop: Option<oneshot::Sender<()>>,
}

/// Every adapter the shell reaches.
pub struct Adapters {
    mailbox: Mailbox,
    /// What the harnesses say, and what the terminals do.
    from_harnesses: Lane,
    from_terminals: Lane,
    clients: BTreeMap<ConnId, Toward<ToClient>>,
    /// What a revocation tells and counts ([`Executor::settled`] says it).
    revocations: Revocations,
    harnesses: BTreeMap<HarnessConn, Harness>,
    store: StoreLink,
    /// The watches: the roots of `files/watch`, the harnesses' install folders, the daemon's own
    /// folder and its program.
    watch: WatchLink,
    log: Logger,
    /// Each connection's ACP version, and what its translation made for the core.
    wires: wire::Wires,
    next_conn: u64,
    tasks: JoinSet<()>,
    /// The client connections' tasks, waited for when the daemon ends ([`Adapters::flush`]).
    connections: JoinSet<()>,
    /// What every git call runs with (`Adapters::serve_git`); none before it is given.
    git: Option<GitShell>,
    /// The search listings the files calls share (`crate::files`), started with git's
    /// environment (`Adapters::serve_git`); none before it is given.
    files: Option<FilesLink>,
    /// Where each harness's process group is kept for the next start (`crate::groups`).
    groups: crate::groups::Keeper,
    /// What a check of the harnesses needs (`Adapters::serve_harnesses`); none before it is
    /// given.
    catalog: Option<Arc<crate::catalog::Catalog>>,
    /// The keeper of the devices' files (`Adapters::serve_devices`); none, as for
    /// `acp --embedded`, and every devices call says the daemon keeps none.
    devices: crate::devices::DevicesLink,
    /// The keeper of the person's sign-in (`Adapters::serve_account`); none, as for
    /// `acp --embedded`, and every account call says the daemon keeps none.
    account: crate::account::AccountLink,
    /// The program that runs the machine's devices with a screen (`Adapters::serve_screens`); none,
    /// as for `acp --embedded`, and every screens call says the daemon runs none.
    screens: screens::ScreensLink,
    /// The terminals' PTYs.
    terminals: TerminalsLink,
    /// Where the core's replies to the MCP bridge go (`Adapters::serve_mcp`); none before it
    /// listens.
    mcp: Option<crate::mcp::McpLink>,
    /// What the daemon reads of itself (`Adapters::serve_itself`); none before it is given.
    itself: Option<Arc<crate::itself::Itself>>,
}

impl Adapters {
    /// Adapters that send their outcomes to `mailbox`.
    #[must_use]
    pub fn new(mailbox: Mailbox, store: StoreLink, log: Logger) -> Self {
        let from_terminals = Lane::new();
        Self {
            watch: WatchLink::start(mailbox.clone()),
            devices: crate::devices::DevicesLink::new(mailbox.clone(), log),
            account: crate::account::AccountLink::new(mailbox.clone()),
            screens: screens::ScreensLink::new(mailbox.clone(), log),
            terminals: TerminalsLink::new(from_terminals.post.clone(), log),
            mailbox,
            from_harnesses: Lane::new(),
            from_terminals,
            clients: BTreeMap::new(),
            revocations: Revocations::default(),
            harnesses: BTreeMap::new(),
            store,
            log,
            wires: wire::Wires::default(),
            next_conn: 1,
            tasks: JoinSet::new(),
            connections: JoinSet::new(),
            git: None,
            files: None,
            groups: crate::groups::Keeper::default(),
            catalog: None,
            mcp: None,
            itself: None,
        }
    }

    /// Once the shell has ended: flushes client connections, closes open terminals and drains
    /// background tasks so PTY process groups and harness-group files clean up before runtime
    /// shutdown (S3, S6, D3), then closes the store.
    pub async fn flush(&mut self) {
        client::flush(self.clients.values_mut(), &mut self.connections).await;
        self.terminals.close_all();
        self.tasks.abort_all();
        drop(
            tokio::time::timeout(std::time::Duration::from_secs(2), async {
                while self.tasks.join_next().await.is_some() {}
            })
            .await,
        );
        self.groups.close().await;
        self.store.close().await;
    }
}

impl Executor for Adapters {
    type Connection = Accepted;

    async fn execute(&mut self, effect: Effect) {
        match effect {
            // A connection gone drops what is sent to it; its close comes back as mail.
            Effect::Client(conn, frame) => self.carry_client(conn, frame),
            // The core closes a connection only when its device is revoked: said first, then the
            // connection is cut, so nothing it was sent before is still written (S1, S6).
            Effect::CloseClient(conn) => {
                self.revocations.revoke(conn);
                if let Some(toward) = self.clients.remove(&conn) {
                    toward.cut();
                }
            }
            Effect::Spawn(spawn) => self.spawn(*spawn),
            Effect::Harness(conn, frame) => self.carry_harness(conn, frame),
            Effect::Stop(conn) => {
                if let Some(stop) = self
                    .harnesses
                    .get_mut(&conn)
                    .and_then(|harness| harness.stop.take())
                {
                    let _ended_already = stop.send(());
                }
            }
            Effect::Store(ask, call) => {
                let wires = &mut self.wires;
                self.store.call(ask, call, |input| wires.push(input)).await;
            }
            Effect::Read(ask, call) => self.read(ask, call),
            Effect::Git(ask, call) => self.git(ask, call),
            Effect::Watch(call) => self.watch.call(call).await,
            // Before `serve_git` nothing searches, so there is no listing to keep.
            Effect::Listing(call) => {
                if let Some(files) = &self.files {
                    files.listing_call(call).await;
                }
            }
            Effect::Log(log) => self.log.write(&log),
            Effect::Exit => {}
            Effect::FollowLog(on) => {
                if let Some(tap) = self.log.tap() {
                    tap.follow(on);
                }
            }
            Effect::Devices(ask, call) => self.devices.call(&mut self.tasks, ask, call),
            Effect::Account(ask, call) => self.account.call(&mut self.tasks, ask, call),
            Effect::Screens(ask, call) => self.screens.call(&mut self.tasks, ask, call),
            Effect::Terminal(call) => self.terminals.call(&mut self.tasks, call),
            // No component of the machine is built in yet (LXD-043 A, B4): the core lets none in
            // without the OS user, which this shell never gives, so no ask reaches here; one
            // that did is dropped and said, never acted on.
            Effect::Computer(_) => {
                let dropped =
                    localixd_core::Log::new(localixd_core::Level::Warn, "computer.no_component");
                self.log.write(&dropped);
            }
            Effect::Mcp(call, reply) => {
                if let Some(mcp) = &self.mcp {
                    mcp.reply(call, reply).await;
                }
            }
        }
    }

    fn open(&mut self, accepted: Accepted) -> Input {
        let conn = ConnId::new(self.next_conn);
        self.next_conn = self.next_conn.saturating_add(1);
        let (outbox, inbox) = localixd_acp::outbox();
        self.wires.open_client(conn);
        self.clients.insert(conn, Toward::new(outbox.clone()));
        let listener = accepted.listener.then(|| accepted.grant.device.clone());
        let words = (accepted.revoke, accepted.regranted);
        self.revocations.opened(conn, words, listener);
        let deliver = ToCore {
            conn,
            mailbox: self.mailbox.clone(),
        };
        self.connections.spawn(client::serve(client::Serving {
            lines: accepted.lines,
            deliver,
            outbox,
            inbox,
            ends_daemon: accepted.ends_daemon,
            log: self.log,
        }));
        Input::Client(conn, ClientEvent::Opened(Box::new(accepted.grant)))
    }

    fn arrived(&mut self, frame: Arrived) {
        self.take_frame(frame);
    }

    fn made(&mut self) -> Option<Input> {
        self.wires.made()
    }

    async fn waiting(&mut self) -> Input {
        loop {
            if let Some(input) = self.made() {
                return input;
            }
            let mail = tokio::select! {
                input = self.store.answered() => return input,
                mail = self.from_harnesses.next() => mail,
                mail = self.from_terminals.next() => mail,
                () = self.terminals.flush() => continue,
                () = toward::room(self.clients.values()) => {
                    self.go_on();
                    continue;
                }
                () = toward::room(self.harnesses.values().map(|harness| &harness.toward)) => {
                    self.go_on();
                    continue;
                }
            };
            match mail {
                Mail::Input(input) => return input,
                Mail::Open(accepted) => return self.open(accepted),
                Mail::Frame(frame) => self.arrived(frame),
            }
        }
    }

    fn settled(&mut self) {
        self.revocations.settle(self.log);
        client::reap(&mut self.tasks, self.log);
        client::reap(&mut self.connections, self.log);
    }

    fn heard(&mut self, input: &Input) {
        match input {
            Input::Client(conn, ClientEvent::Closed) => {
                self.clients.remove(conn);
                self.wires.client_gone(*conn);
                self.revocations.gone(*conn);
            }
            Input::Harness(conn, HarnessEvent::Ended(_)) => {
                self.harnesses.remove(conn);
                self.wires.harness_gone(*conn);
            }
            Input::Terminal(id, TerminalEvent::Exited(_) | TerminalEvent::Failed(_)) => {
                self.terminals.gone(id);
            }
            Input::Grants(grants) => {
                self.revocations.regranted();
                self.screens.regranted(grants);
            }
            Input::Client(..)
            | Input::Terminal(..)
            | Input::Computer(_)
            | Input::Harness(..)
            | Input::Store(..)
            | Input::Read(..)
            | Input::Git(..)
            | Input::Devices(..)
            | Input::Account(..)
            | Input::Screens(..)
            | Input::ScreensComing(..)
            | Input::AccountChanged(_)
            | Input::TrustChanged(_)
            | Input::TrustRequest(_)
            | Input::Watch(_)
            | Input::Due
            | Input::Shutdown
            | Input::Retire
            | Input::Started { .. }
            | Input::Path { .. }
            | Input::Preparing(_)
            | Input::Mcp(_)
            | Input::Logged { .. } => {}
        }
    }
}
