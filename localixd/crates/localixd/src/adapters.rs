//! The real [`Executor`]: each effect of the core carried to its adapter. A client is an ACP
//! connection served by `localixd-acp` over the lines a transport made; a harness is a process
//! group from `localixd-process` whose pipes are lines driven by `localixd-acp`; the store runs on
//! a thread of its own (async-spawn-blocking). Every outcome comes back as mail.

use std::collections::BTreeMap;

use localixd_acp::{Deliver, Inbound, Outbox, ToClient, ToHarness};
use localixd_contracts::access::DeviceGrant;
use localixd_core::{ClientEvent, ConnId, Effect, HarnessConn, HarnessEvent, Input, TerminalEvent};
use localixd_transport::Lines as LinePair;
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinSet;

mod client;
mod harness;
mod revocations;
mod terminals;
mod wire;

pub use wire::SLOW_CLIENT;

use crate::files::FilesLink;
use crate::git::GitShell;
use crate::log::Logger;
use crate::shell::{Arrived, Executor, Mail};
use crate::store::StoreLink;
use crate::watch::{AccessFollow, WatchLink};
use revocations::Revocations;
use terminals::TerminalsLink;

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

/// A harness process: its connection's outbox, and the word that stops it.
struct Harness {
    outbox: Outbox<ToHarness>,
    stop: Option<oneshot::Sender<()>>,
}

/// Every adapter the shell reaches.
pub struct Adapters {
    mailbox: Mailbox,
    clients: BTreeMap<ConnId, Outbox<ToClient>>,
    /// What a revocation tells and counts ([`Executor::settled`] says it).
    revocations: Revocations,
    harnesses: BTreeMap<HarnessConn, Harness>,
    store: StoreLink,
    /// The watches: the sessions folders the core follows, and `access.toml`.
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
    catalog: Option<std::sync::Arc<crate::catalog::Catalog>>,
    /// The keeper of the devices' files (`Adapters::serve_devices`); none, as for
    /// `acp --embedded`, and every devices call says the daemon keeps none.
    devices: crate::devices::DevicesLink,
    /// The keeper of the person's sign-in (`Adapters::serve_account`); none, as for
    /// `acp --embedded`, and every account call says the daemon keeps none.
    account: crate::account::AccountLink,
    /// The terminals' PTYs.
    terminals: TerminalsLink,
    /// Where the core's replies to the MCP bridge go (`Adapters::serve_mcp`); none before it
    /// listens.
    mcp: Option<crate::mcp::McpLink>,
    /// What the daemon reads of itself (`Adapters::serve_itself`); none before it is given.
    itself: Option<std::sync::Arc<crate::itself::Itself>>,
}

impl Adapters {
    /// Adapters that send their outcomes to `mailbox`.
    #[must_use]
    pub fn new(mailbox: Mailbox, store: StoreLink, log: Logger) -> Self {
        Self {
            watch: WatchLink::start(mailbox.clone()),
            devices: crate::devices::DevicesLink::new(mailbox.clone(), log),
            account: crate::account::AccountLink::new(mailbox.clone()),
            terminals: TerminalsLink::new(mailbox.clone(), log),
            mailbox,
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

    /// Starts the MCP bridge (`crate::mcp`): the base of its addresses, for the core; none when
    /// it could not listen.
    pub async fn serve_mcp(&mut self) -> Option<String> {
        let (link, base) =
            crate::mcp::start(&mut self.tasks, self.mailbox.clone(), self.log).await?;
        self.mcp = Some(link);
        Some(base)
    }

    /// Follows `access.toml` from now on: each change reaches the core as each device's grant.
    pub async fn follow_access(&self, follow: AccessFollow) {
        self.watch.follow_access(follow).await;
    }

    /// Follows the daemon's program from now on: replaced, the core is told to retire.
    pub async fn follow_binary(&self, follow: crate::watch::BinaryFollow) {
        self.watch.follow_binary(follow).await;
    }

    /// Carries out the core's git calls from now on with `git` (built once at start), and the
    /// files calls, whose search runs git from the same environment and never walks below the
    /// person's `home` (`crate::boot::person_home`).
    pub fn serve_git(&mut self, mut git: GitShell, home: Option<std::sync::Arc<std::path::Path>>) {
        git.person.clone_from(&home);
        self.files = Some(FilesLink::start(git.base(), home));
        self.git = Some(git);
    }

    /// Checks the harnesses against the machine again with `catalog` from now on, on a client's
    /// `_ai.localix/harnesses/refresh`.
    pub fn serve_harnesses(&mut self, catalog: std::sync::Arc<crate::catalog::Catalog>) {
        self.catalog = Some(catalog);
    }

    /// Reads the daemon's own facts and log with `itself` from now on.
    pub fn serve_itself(&mut self, itself: crate::itself::Itself) {
        self.itself = Some(std::sync::Arc::new(itself));
    }

    /// Serves the devices calls with `keeper` from now on (`localixd serve`).
    pub fn serve_devices(&mut self, keeper: crate::devices::DevicesKeeper) {
        self.devices.serve(keeper);
    }

    /// Serves the account calls with `keeper`, and the machines' and the trust log's with the
    /// relay's client and the trust keeper while the relay is on, from now on (`localixd serve`).
    pub fn serve_account(
        &mut self,
        keeper: crate::account::AccountKeeper,
        relay: Option<crate::account::RelayParts>,
    ) {
        self.account.serve(keeper, relay, &mut self.tasks);
    }

    /// Keeps each harness's process group with `groups` from now on (`crate::groups`).
    pub fn keep_groups(&mut self, groups: crate::groups::Keeper) {
        self.groups = groups;
    }

    /// Once the shell has ended: flushes client connections, closes open terminals and drains
    /// background tasks so PTY process groups and harness-group files clean up before runtime
    /// shutdown (S3, S6, D3), then closes the store.
    pub async fn flush(&mut self) {
        client::flush(self.clients.values(), &mut self.connections).await;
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
            Effect::Client(conn, frame) => self.carry_client(conn, frame).await,
            // The core closes a connection only when its device is revoked: said first, then the
            // connection is cut, so nothing it was sent before is still written (S1, S6).
            Effect::CloseClient(conn) => {
                self.revocations.revoke(conn);
                if let Some(outbox) = self.clients.remove(&conn) {
                    outbox.cut();
                }
            }
            Effect::Spawn(spawn) => self.spawn(*spawn).await,
            Effect::Harness(conn, frame) => self.carry_harness(conn, frame).await,
            Effect::Stop(conn) => {
                if let Some(stop) = self
                    .harnesses
                    .get_mut(&conn)
                    .and_then(|harness| harness.stop.take())
                {
                    let _ended_already = stop.send(());
                }
            }
            Effect::Store(ask, call) => self.store.call(ask, call).await,
            Effect::Read(ask, call) => {
                self.tasks.spawn(crate::reads::read(
                    self.mailbox.clone(),
                    self.files.clone(),
                    self.catalog.clone(),
                    self.itself.clone(),
                    ask,
                    call,
                ));
            }
            Effect::Git(ask, call) => {
                self.tasks.spawn(crate::git::git(
                    self.mailbox.clone(),
                    ask,
                    self.git.clone(),
                    call,
                ));
            }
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
        self.clients.insert(conn, outbox.clone());
        let listener = accepted.listener.then(|| accepted.grant.device.clone());
        self.revocations.opened(conn, accepted.revoke, listener);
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

    async fn arrived(&mut self, frame: Arrived) {
        self.take_frame(frame).await;
    }

    fn made(&mut self) -> Option<Input> {
        self.wires.made()
    }

    fn settled(&mut self) {
        self.revocations.settle(self.log);
        self.wires.settled();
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
            Input::Client(..)
            | Input::Terminal(..)
            | Input::Computer(_)
            | Input::Harness(..)
            | Input::Store(..)
            | Input::Read(..)
            | Input::Git(..)
            | Input::Devices(..)
            | Input::Account(..)
            | Input::AccountChanged(_)
            | Input::TrustChanged(_)
            | Input::TrustRequest(_)
            | Input::Watch(_)
            | Input::Grants(_)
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
