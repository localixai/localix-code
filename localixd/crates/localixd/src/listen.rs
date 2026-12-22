//! `serve`'s listeners: the Unix socket, and the TCP port its flags or `daemon.toml` set
//! (`--listen`, `[listen] tcp`; [`bound`]). A TCP connection whose peer the decided port does not
//! admit (`Port::admits`: this machine, or the allow list) is closed before its request is read.
//! Each other connection's request is read on a task of its own, decided by the gate
//! ([`gate`]) as the files say at that moment (a fact read at use, no copy kept fresh by a timer),
//! then answered or upgraded and handed to the shell as its device, with a word that makes its
//! close a revocation's (`4403`). Tickets are kept by one task, the only owner of them (P2).

mod bound;
mod gate;
mod machine;
mod owner;
mod serve;
mod tickets;

pub use bound::bind;
pub use owner::owner_token;

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use localixd_config::daemon::Port;
use localixd_core::{Level, Log};
use localixd_transport::{Head, Socket, Tcp};
use tokio::sync::{Semaphore, mpsc, oneshot};
use tokio::task::JoinSet;
use tokio::time::Instant;

use crate::access_log::{AccessEvent, Via};
use crate::adapters::Mailbox;
use crate::devices::AccessView;
use crate::log::Logger;
use gate::{Decision, Gate, Way, needs_view};
use serve::serve_one;
use tickets::Tickets;
pub(crate) use tickets::ct_eq;

/// Requests waiting for the gate before a listener waits to send one more (S6).
const GATE_QUEUE: usize = 64;
/// Most connections being read, decided, or upgraded at once (S6): so many on the socket, which is
/// the person's own, and so many on the ports together, where a peer has proved nothing yet, so
/// whoever fills the ports holds up nobody on the socket.
const MOST_CONNECTIONS: usize = 128;
/// Short pause after an accept error (for example `EMFILE`) to avoid a tight CPU spin (S6).
const ACCEPT_PAUSE: Duration = Duration::from_millis(50);

/// What the listeners need.
#[derive(Debug, Clone)]
pub struct ListenSetup {
    /// The daemon's folder.
    pub home: PathBuf,
    /// Its environment (`HOME` for `~` in `access.toml`).
    pub env: BTreeMap<String, String>,
    /// The log and `access.log`.
    pub log: Logger,
    /// The shell's mailbox, where a connection let in is handed.
    pub mailbox: Mailbox,
    /// Pages, beyond the listener's own, that may connect.
    pub allowed: Vec<String>,
    /// The owner's token (`token`, made at the first `serve`) by its SHA-256 in hex.
    pub owner: String,
    /// The relay's client, which carries the socket's `?machine=` to another machine; none
    /// while the relay is off.
    pub machines: Option<crate::relay::Machines>,
    /// The link's keeper, which answers a page's own stream (`/v1/local`) as the link's; none
    /// while the relay is off.
    pub link: Option<crate::link::LinkHandle>,
}

/// One request for the gate, and where its decision goes.
struct Ask {
    way: Way,
    head: Head,
    reply: oneshot::Sender<Decision>,
}

/// 32 random bytes in URL-safe base64.
fn random_text() -> Option<String> {
    let mut bytes = [0_u8; 32];
    localixd_e2e::random(&mut bytes).ok()?;
    Some(crate::devices::base64url(&bytes))
}

/// The gate's task: each request decided as the files say now, the tickets its own.
async fn keep_gate(setup: ListenSetup, mut asks: mpsc::Receiver<Ask>) {
    let started = Instant::now();
    let mut tickets = Tickets::default();
    let empty_view = AccessView::default();
    while let Some(ask) = asks.recv().await {
        let loaded = if needs_view(ask.way, &ask.head, &setup.allowed) {
            let (home, env) = (setup.home.clone(), setup.env.clone());
            let read = tokio::task::spawn_blocking(move || crate::devices::read_view(&home, &env));
            // A file that does not read lets nobody in (every grant missing), and is said.
            match read.await {
                Ok(Ok(view)) => Some(view),
                Ok(Err(error)) => {
                    let said = Log::new(Level::Warn, "access.unreadable").with("error", error);
                    setup.log.write(&said);
                    None
                }
                Err(_) => None,
            }
        } else {
            None
        };
        let view = loaded.as_ref().unwrap_or(&empty_view);
        let gate = Gate {
            way: ask.way,
            allowed: &setup.allowed,
            view,
            owner: &setup.owner,
        };
        let now = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let decision = gate.decide(&ask.head, &mut tickets, now, &mut random_text);
        drop(ask.reply.send(decision));
    }
}

/// A TCP peer the port does not admit, closed unread: said in the log with its address and in
/// `access.log` (S7: nothing it sent is read, so nothing of it is said).
fn turned_away(log: Logger, peer: SocketAddr) {
    let reason = "address not allowed";
    let said = Log::new(Level::Warn, "tcp.refused")
        .with("peer", peer.ip())
        .with("reason", reason);
    log.write(&said);
    log.access(&AccessEvent::Refused {
        via: Via::Tcp,
        status: None,
        reason: reason.to_owned(),
    });
}

/// What listens: stopped when dropped (the socket's file removed with it).
#[derive(Debug)]
pub struct Listening {
    tasks: JoinSet<()>,
    /// The socket (on Windows, the named pipe) listened on.
    socket: PathBuf,
    /// The TCP address taken (`127.0.0.1:7777`, the port a 0 took); none when no port is set.
    tcp: Option<String>,
}

impl Listening {
    /// The socket (on Windows, the named pipe) listened on.
    #[must_use]
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    /// The TCP address taken; none when no port is set.
    #[must_use]
    pub fn tcp(&self) -> Option<&str> {
        self.tcp.as_deref()
    }

    /// Stops every listener and the gate.
    pub async fn stop(mut self) {
        self.tasks.abort_all();
        while self.tasks.join_next().await.is_some() {}
    }
}

/// Accepts on a TCP listener: a peer `decided` does not admit is closed unread, every other
/// connection's request is read and decided as `way`'s.
fn accept(
    tcp: Tcp,
    decided: Port,
    way: Way,
    gate: mpsc::Sender<Ask>,
    setup: ListenSetup,
    room: Arc<Semaphore>,
) -> impl Future<Output = ()> + Send {
    let log = setup.log;
    async move {
        loop {
            let Ok(permit) = Arc::clone(&room).acquire_owned().await else {
                return;
            };
            match tcp.accept().await {
                Ok((_, peer)) if !decided.admits(peer.ip()) => {
                    drop(permit);
                    turned_away(log, peer);
                }
                Ok((stream, _)) => {
                    tokio::spawn(serve_one(stream, way, gate.clone(), setup.clone(), permit));
                }
                Err(error) => {
                    drop(permit);
                    let said = Log::new(Level::Warn, "tcp.accept_failed").with("error", error);
                    log.write(&said);
                    tokio::time::sleep(ACCEPT_PAUSE).await;
                }
            }
        }
    }
}

/// Starts the gate and the listeners: the socket, the TCP port when one is set, with the decided
/// port that says which peers it admits, and the ports of devices' own streams that were bound
/// (the pages' own port, the network door), each with its way.
#[must_use]
fn start(
    socket: Socket,
    tcp: Option<(Tcp, Port)>,
    pages: Vec<(Tcp, Port, Way)>,
    setup: &ListenSetup,
) -> Listening {
    let mut tasks = JoinSet::new();
    let path = socket.path().to_owned();
    let socket_room = Arc::new(Semaphore::new(MOST_CONNECTIONS));
    let ports_room = Arc::new(Semaphore::new(MOST_CONNECTIONS));
    let (gate, asks) = mpsc::channel(GATE_QUEUE);
    tasks.spawn(keep_gate(setup.clone(), asks));
    let (on_socket, log) = (gate.clone(), setup.log);
    let socket_setup = setup.clone();
    tasks.spawn(async move {
        loop {
            let Ok(permit) = Arc::clone(&socket_room).acquire_owned().await else {
                return;
            };
            match socket.accept().await {
                Ok(stream) => {
                    let (gate, setup) = (on_socket.clone(), socket_setup.clone());
                    tokio::spawn(serve_one(stream, Way::Socket, gate, setup, permit));
                }
                Err(error) => {
                    drop(permit);
                    log.write(&Log::new(Level::Warn, "socket.accept_failed").with("error", error));
                    tokio::time::sleep(ACCEPT_PAUSE).await;
                }
            }
        }
    });
    let mut address = None;
    if let Some((tcp, decided)) = tcp {
        let port = tcp.port().unwrap_or(0);
        let host = decided.tcp().host;
        let loopback = matches!(decided, Port::Loopback(_));
        address = Some(String::from(localixd_config::daemon::Tcp { host, port }));
        let way = Way::Tcp { port, loopback };
        tasks.spawn(accept(
            tcp,
            decided,
            way,
            gate.clone(),
            setup.clone(),
            Arc::clone(&ports_room),
        ));
    }
    for (tcp, decided, way) in pages {
        tasks.spawn(accept(
            tcp,
            decided,
            way,
            gate.clone(),
            setup.clone(),
            Arc::clone(&ports_room),
        ));
    }
    Listening {
        tasks,
        socket: path,
        tcp: address,
    }
}
