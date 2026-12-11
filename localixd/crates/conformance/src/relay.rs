//! A fake relay for the link's conformance: one listener on the loopback that serves daemons as
//! the Localix relay does (docs/link.md): every upgrade admitted by the subprotocol, a bearer the
//! fake issuer signed for this relay ([`crate::issuer`]) and the device's proof of its key; then
//! the machine's link `/v1/link` with its hello, its spare and its streams `/v1/stream/<id>`,
//! another daemon's `/v1/connect/<device>`, `GET /v1/machines`, and each account's trust log
//! (`GET` and `POST /v1/log`, the enrolments passed between its devices, a stream only between
//! devices the log holds). A case holds the client's end of a stream itself ([`Relay::stream`]),
//! and may have the relay lie about a log ([`Relay::lie`]). Like the relay it reads no frame of a stream; unlike
//! it, it keeps every byte both ways (`seen`), can change, drop, repeat or inject frames
//! (`tamper`), and can go silent, half-close, close or restart a link.
//!
//! Std threads and blocking sockets (test code, R5): an accept thread, a thread per socket, and
//! one hub thread that owns the state (`hub`), so nothing locks.

mod admit;
mod conn;
pub(crate) mod http;
mod hub;
mod log;
mod logs;
mod stream;
mod upgraded;
pub use stream::StreamEnd;

use crate::Failure;
use hub::{Hub, Look, ToHub, TrustCall, Until};
use serde_json::Value;
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::Duration;

/// How long an ask of the relay itself may take: it answers at once.
/// The path the fake relay's endpoints are under, so every case dials an address with a path,
/// as the Localix relay's is (`https://platform.localix.ai/relay`).
pub const PATH: &str = "/relay";

const ASK_WITHIN: Duration = Duration::from_secs(10);
/// How long a stream asked of a link waits for the daemon's dial.
const DIAL_WITHIN: Duration = Duration::from_secs(20);

/// Which way a frame crossed the relay.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Way {
    /// From the browser to the daemon.
    ToDaemon,
    /// From the daemon to the browser.
    ToBrowser,
}

/// One frame as the relay saw it, before any tampering.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seen {
    /// The stream's number, from 1 ([`StreamEnd::number`]).
    pub stream: usize,
    /// Which way it went.
    pub way: Way,
    /// Its bytes.
    pub frame: Vec<u8>,
}

/// One connection a daemon asked for, and how the relay answered it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Dial {
    /// `/v1/link`, `/v1/stream/spare`, `/v1/stream/<id>` or `/v1/connect/<device>`.
    pub path: String,
    /// 101 when upgraded; else the refusal (404, 426, 401).
    pub status: u16,
    /// The close it was ended with once upgraded, before carrying anything (4403, 4404, 1008).
    pub closed: Option<u16>,
    /// The account its bearer names.
    pub account: Option<String>,
    /// The device its proof names.
    pub device: Option<String>,
    /// A link's hello.
    pub hello: Option<Value>,
}

/// How a stream closed: the code and reason of its close frame (1006 with none).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Closed {
    /// The close code.
    pub code: u16,
    /// The reason, in the clear.
    pub reason: String,
}

/// What a browser's end hears next.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Received {
    /// A binary frame from the daemon.
    Frame(Vec<u8>),
    /// The stream closed.
    Closed(Closed),
}

/// What the relay does with each frame of a stream: the frames it carries instead (none drops
/// it, two repeat or inject). The index counts that stream's frames of that way, from 0.
pub type Tamper = Arc<dyn Fn(Way, usize, &[u8]) -> Vec<Vec<u8>> + Send + Sync>;

/// A lie the relay tells about the accounts' trust logs (`docs/trust.md`, "What the relay can
/// and cannot do").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lie {
    /// Every log shown with only its first entries, this many.
    Rollback(usize),
    /// From now on each device sees and writes a log of its own, starting from the account's.
    Fork,
}

/// The relay, serving until dropped.
#[derive(Debug)]
pub struct Relay {
    port: u16,
    hub: SyncSender<ToHub>,
    stop: Arc<AtomicBool>,
}

impl Relay {
    /// Starts a relay on a free loopback port.
    ///
    /// # Errors
    /// A [`Failure`] when the loopback cannot be listened on.
    pub fn start() -> Result<Self, Failure> {
        let listener =
            TcpListener::bind("127.0.0.1:0").map_err(|error| Failure(format!("relay: {error}")))?;
        let port = listener
            .local_addr()
            .map_err(|error| Failure(format!("relay: {error}")))?
            .port();
        let (hub, heard) = sync_channel(4096);
        let origin = format!("http://127.0.0.1:{port}{PATH}");
        let audience = origin.clone();
        thread("relay-hub", move || Hub::new(audience).run(&heard))?;
        let stop = Arc::new(AtomicBool::new(false));
        let (accepting, stopping) = (hub.clone(), Arc::clone(&stop));
        thread("relay-accept", move || {
            let conns = AtomicU64::new(0);
            for socket in listener.incoming() {
                if stopping.load(Ordering::Relaxed) {
                    break;
                }
                let Ok(socket) = socket else { continue };
                let conn = conns.fetch_add(1, Ordering::Relaxed);
                let (hub, origin) = (accepting.clone(), origin.clone());
                let spawned = thread(&format!("relay-{conn}"), move || {
                    conn::serve(socket, conn, &origin, &hub);
                });
                if let Err(Failure(why)) = spawned {
                    eprintln!("relay: {why}");
                }
            }
        })?;
        Ok(Self { port, hub, stop })
    }

    /// The relay's address, as `[relay] url` names it and its tokens' `aud` is: its endpoints
    /// are under the path [`PATH`], as a relay served beside other things is.
    #[must_use]
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}{PATH}", self.port)
    }

    /// Sets the tamper hook of every stream opened from now on (`None`: carry as they are).
    pub fn tamper(&self, tamper: Option<Tamper>) {
        let _stopped = self.hub.send(ToHub::Tamper(tamper));
    }

    /// Waits until `n` links have been admitted, ever.
    ///
    /// # Errors
    /// A [`Failure`] naming the dials so far when `within` passed first.
    pub fn wait_link(&self, n: usize, within: Duration) -> Result<(), Failure> {
        self.wait(Until::Dialled(n), within)
    }

    /// Waits until exactly `n` links are open.
    ///
    /// # Errors
    /// As [`Relay::wait_link`].
    pub fn wait_open(&self, n: usize, within: Duration) -> Result<(), Failure> {
        self.wait(Until::Open(n), within)
    }

    fn wait(&self, until: Until, within: Duration) -> Result<(), Failure> {
        let (reply, answered) = sync_channel(1);
        self.ask(ToHub::Wait(until, reply))?;
        answered.recv_timeout(within).map_err(|error| {
            let dials = self.look().unwrap_or_default().dials;
            Failure(format!(
                "{until:?} not met in {within:?} ({error}); dials: {dials:?}"
            ))
        })
    }

    /// Waits until the device of the `n`-th link dialled (from 1) is in its account's log.
    ///
    /// # Errors
    /// As [`Relay::wait_link`].
    pub fn wait_trusted(&self, n: usize, within: Duration) -> Result<(), Failure> {
        self.wait(Until::Trusted(n), within)
    }

    /// From now on the relay tells `lie` (`None`: the truth again), and says each link the tip
    /// it then shows.
    pub fn lie(&self, lie: Option<Lie>) {
        let _stopped = self.hub.send(ToHub::Trust(TrustCall::Lie(lie)));
    }

    /// How many entries `account`'s log truly holds.
    #[must_use]
    pub fn log_seq(&self, account: &str) -> usize {
        let (reply, answered) = sync_channel(1);
        let asked = self.ask(ToHub::Trust(TrustCall::Seq(account.to_owned(), reply)));
        asked
            .ok()
            .and_then(|()| answered.recv_timeout(ASK_WITHIN).ok())
            .unwrap_or(0)
    }

    /// The links admitted so far.
    #[must_use]
    pub fn links_dialled(&self) -> usize {
        self.look().map_or(0, |look| look.links)
    }

    /// Every upgrade a daemon asked for, in order.
    #[must_use]
    pub fn dials(&self) -> Vec<Dial> {
        self.look().unwrap_or_default().dials
    }

    /// The links open now.
    #[must_use]
    pub fn links_open(&self) -> usize {
        self.look().map_or(0, |look| look.open)
    }

    /// Every frame of every stream both ways, as the relay saw them.
    #[must_use]
    pub fn seen(&self) -> Vec<Seen> {
        self.look().unwrap_or_default().seen
    }

    /// A client's stream to the newest link's machine, held by the case: the machine's spare
    /// when it holds one, else `{"open": "<id>"}` on its link, and its dial of it.
    ///
    /// # Errors
    /// A [`Failure`] when no link is up or the daemon does not dial in time.
    pub fn stream(&self) -> Result<StreamEnd, Failure> {
        self.stream_on(None)
    }

    /// A client's stream asked of the `link`-th link dialled (from 1), never on a spare: for a
    /// case with two daemons linked.
    ///
    /// # Errors
    /// As [`Relay::stream`].
    pub fn stream_via(&self, link: usize) -> Result<StreamEnd, Failure> {
        self.stream_on(Some(link))
    }

    fn stream_on(&self, via: Option<usize>) -> Result<StreamEnd, Failure> {
        let (reply, answered) = sync_channel(1);
        self.ask(ToHub::Stream(via, reply))?;
        let parts = answered
            .recv_timeout(DIAL_WITHIN)
            .map_err(|error| Failure(format!("no stream dialled in {DIAL_WITHIN:?}: {error}")))?
            .map_err(|why| Failure(format!("no stream: {why}")))?;
        Ok(StreamEnd::new(parts, self.hub.clone()))
    }

    /// Every socket open now goes quiet: no pings, nothing read or answered, the TCP connection
    /// kept (no FIN). Sockets dialled later are served as before.
    pub fn go_silent(&self) {
        let _stopped = self.hub.send(ToHub::Silent);
    }

    /// Every open link's TCP write side shut (a FIN) with no close frame.
    pub fn half_close(&self) {
        let _stopped = self.hub.send(ToHub::HalfClose);
    }

    /// Every open link closed with `code`.
    pub fn close_link(&self, code: u16) {
        let _stopped = self.hub.send(ToHub::CloseLink(code));
    }

    /// The relay restarts: `{"restarting":{"inMs":in_ms}}` on every open link, then 1012.
    pub fn restart(&self, in_ms: u64) {
        let _stopped = self.hub.send(ToHub::Restart(in_ms));
    }

    fn look(&self) -> Result<Look, Failure> {
        let (reply, answered) = sync_channel(1);
        self.ask(ToHub::Look(reply))?;
        answered
            .recv_timeout(ASK_WITHIN)
            .map_err(|error| Failure(format!("the relay did not answer: {error}")))
    }

    fn ask(&self, message: ToHub) -> Result<(), Failure> {
        self.hub
            .send(message)
            .map_err(|error| Failure(format!("the relay has stopped: {error}")))
    }
}

impl Drop for Relay {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let _stopped = self.hub.send(ToHub::Stop);
        // The accept thread wakes on one more connection and sees the stop.
        let _woken = TcpStream::connect(("127.0.0.1", self.port));
    }
}

/// Checks one ACP message a client opened from a stream against the official v2 schema, as the
/// stdio cases' messages are (`answering`: the method it answers, when it is an answer).
#[must_use]
pub fn acp_v2_mismatches(message: &Value, answering: Option<&str>) -> Vec<String> {
    crate::schema::acp_v2().mismatches(message, answering)
}

/// A named thread.
pub(crate) fn thread(name: &str, body: impl FnOnce() + Send + 'static) -> Result<(), Failure> {
    std::thread::Builder::new()
        .name(name.into())
        .spawn(body)
        .map(drop)
        .map_err(|error| Failure(format!("{name}: {error}")))
}
