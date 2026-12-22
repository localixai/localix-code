//! The relay of the link's conformance: Localix Code's real relay (`server/`, docs/RELAY.md) served
//! in the process ([`inner`]), its trust logs in memory and its issuer the fake one
//! ([`crate::issuer`]), behind a front ([`front`]) that every daemon, page and case dials. The relay
//! admits, routes, pairs and keeps the logs as it does in production; the front is what stands
//! between the daemon and it, and what a case observes and misbehaves through. It keeps every dial
//! (`dials`) and every frame of a client's stream both ways (`seen`), can change, drop, repeat,
//! inject or hold those frames (`tamper`), can go silent, half-close, close or announce a restart
//! on what is open, and can tell a lying relay's lies about a log ([`Lie`]). A case holds the
//! client's end of a stream itself ([`Relay::stream`]: a guest's stream to the machine, as a phone
//! paired by a code has one).
//!
//! It all runs on one tokio runtime ([`runtime`]); a case is a thread that waits on it.

mod faults;
mod front;
mod inner;
mod look;
pub mod page;
mod runtime;
mod stream;
pub use stream::StreamEnd;

use crate::Failure;
use front::{CASE_HEADER, Front, Kind, shown, tip_frame, truth};
use relay_memory::MemoryTrust;
use serde_json::Value;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::runtime::Handle;
use tokio::sync::watch;

/// The path the relay's endpoints are under, so every case dials an address with a path, as the
/// local stand's relay is (`http://localhost:8787/relay`).
pub const PATH: &str = "/relay";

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
    /// Every device but one is shown a log of another making ([`Relay::show_another`]), which
    /// takes their entries.
    Another,
    /// No log is given to anyone: `GET` and `POST /v1/log` answer 503, while the links are told
    /// the tip as it is.
    Refused,
    /// A page's enrolment `done` never reaches it: its socket only closes (1000), as a lost
    /// frame would leave it. The log itself is told as it is.
    SwallowDone,
    /// A device the log removes keeps its sockets: the relay does not cut them (as one whose
    /// close command was lost would not). The machine must end their streams itself.
    KeepRemoved,
}

/// What a relay is started with: its issuer, the origins of the pages it serves, how long a
/// page's enrolment may wait for each step and in all (docs/RELAY.md says a minute and five
/// minutes; a case shortens them), and how many new requests the account makes in its window
/// (many, as the local stand allows; a case lowers it to be told `limited`).
#[derive(Debug, Clone)]
pub struct Options {
    issuer: String,
    web: Vec<String>,
    /// Each MCP resource and the device id of the server behind it.
    mcp_servers: Vec<(String, String)>,
    step: Duration,
    whole: Duration,
    requests: usize,
}

impl Options {
    /// A relay taking the tokens of the issuer at `issuer`, serving no page.
    #[must_use]
    pub fn new(issuer: &str) -> Self {
        Self {
            issuer: issuer.to_owned(),
            web: Vec::new(),
            mcp_servers: Vec::new(),
            step: Duration::from_secs(60),
            whole: Duration::from_secs(300),
            requests: 1000,
        }
    }

    /// Serving the pages of `origin` too: their tickets, requests and sockets.
    #[must_use]
    pub fn web(mut self, origin: &str) -> Self {
        self.web.push(origin.to_owned());
        self
    }

    /// Admitting MCP resource tokens whose audience is `resource` for listing, and for connecting
    /// from the device `server`, the MCP server's own.
    #[must_use]
    pub fn mcp_server(mut self, resource: &str, server: &str) -> Self {
        self.mcp_servers
            .push((resource.to_owned(), server.to_owned()));
        self
    }

    /// A page's enrolment waiting at most `step` for each step and `whole` in all.
    #[must_use]
    pub const fn enrolment_waits(mut self, step: Duration, whole: Duration) -> Self {
        self.step = step;
        self.whole = whole;
        self
    }

    /// The account making at most `most` new enrolment requests in the relay's window.
    #[must_use]
    pub const fn enrolment_requests(mut self, most: usize) -> Self {
        self.requests = most;
        self
    }
}

/// The relay and its front, serving until dropped.
pub struct Relay {
    port: u16,
    issuer: String,
    front: Arc<Front>,
    handle: Handle,
    stop: watch::Sender<bool>,
}

impl std::fmt::Debug for Relay {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Relay")
            .field("port", &self.port)
            .finish_non_exhaustive()
    }
}

impl Relay {
    /// Starts the relay and its front on free loopback ports.
    ///
    /// # Errors
    /// A [`Failure`] when the loopback cannot be listened on or the relay cannot start.
    pub fn start(options: &Options) -> Result<Self, Failure> {
        let handle = runtime::runtime()?;
        let (stop, stopping) = watch::channel(false);
        let store = Arc::new(MemoryTrust::default());
        let (port, front) = handle.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0")
                .await
                .map_err(|error| Failure(format!("the front's port: {error}")))?;
            let port = listener
                .local_addr()
                .map_err(|error| Failure(format!("the front's port: {error}")))?
                .port();
            let address = format!("http://127.0.0.1:{port}{PATH}");
            let upstream =
                inner::serve(options, &address, Arc::clone(&store), stopping.clone()).await?;
            let front = Arc::new(Front::new(store, upstream));
            tokio::spawn(front::serve(Arc::clone(&front), listener, stopping));
            Ok::<_, Failure>((port, front))
        })?;
        Ok(Self {
            port,
            issuer: options.issuer.clone(),
            front,
            handle,
            stop,
        })
    }

    /// The relay's address, as `[relay] url` names it and its tokens' `aud` is: its endpoints are
    /// under the path [`PATH`], as a relay served beside other things is.
    #[must_use]
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}{PATH}", self.port)
    }

    /// The issuer whose tokens the relay takes.
    #[must_use]
    pub fn issuer(&self) -> &str {
        &self.issuer
    }

    /// Sets the tamper hook of every client stream opened from now on (`None`: carry as they are).
    pub fn tamper(&self, tamper: Option<Tamper>) {
        self.handle
            .block_on(self.front.change(|state| state.tamper = tamper));
    }

    /// From now on every device but `spared` is shown the log of `entries` in the place of its
    /// account's ([`Lie::Another`]).
    pub fn show_another(&self, entries: Vec<Vec<u8>>, spared: &str) {
        let another = Some((entries, spared.to_owned()));
        self.handle
            .block_on(self.front.change(|state| state.another = another));
        self.lie(Some(Lie::Another));
    }

    /// From now on the relay tells `lie` (`None`: the truth again), and says each link the tip
    /// it then shows.
    pub fn lie(&self, lie: Option<Lie>) {
        self.handle.block_on(async {
            self.front
                .change(|state| {
                    state.lie = lie;
                    state.forks.clear();
                })
                .await;
            let links: Vec<(String, String)> = {
                let state = self.front.state().await;
                let open = state
                    .open
                    .iter()
                    .filter(|(_, open)| open.kind == Kind::Link);
                open.filter_map(|(id, _)| state.who(*id)).collect()
            };
            for (account, device) in links {
                let entries = match shown(&self.front, &account, Some(&device)).await {
                    Some(entries) => entries,
                    None => truth(&self.front, &account).await,
                };
                front::tell_links(&self.front, &device, &tip_frame(&entries)).await;
            }
        });
    }

    /// A client's stream to the newest link's machine, held by the case: a guest's stream
    /// (`/v1/reach/<device>`), which the relay gives the machine's spare or asks it to dial.
    ///
    /// # Errors
    /// A [`Failure`] when no link is open, or the relay cannot be reached.
    pub fn stream(&self) -> Result<StreamEnd, Failure> {
        let device = self.newest_link()?;
        self.case_stream(&format!("/v1/reach/{device}"))
    }

    /// A guest's stream to the machine `device` (`/v1/reach/<device>`), whichever link is newest.
    ///
    /// # Errors
    /// As [`Relay::stream`].
    pub fn stream_to(&self, device: &str) -> Result<StreamEnd, Failure> {
        self.case_stream(&format!("/v1/reach/{device}"))
    }

    /// A client's stream to the machine of the `link`-th link dialled (from 1): for a case with
    /// two daemons linked.
    ///
    /// # Errors
    /// As [`Relay::stream`].
    pub fn stream_via(&self, link: usize) -> Result<StreamEnd, Failure> {
        let dials = self.dials();
        let mut links = dials.iter().filter(|dial| dial.path == "/v1/link");
        let device = links
            .nth(link.saturating_sub(1))
            .and_then(|dial| dial.device.clone());
        let device = device.ok_or_else(|| Failure(format!("no link {link}: {dials:?}")))?;
        self.case_stream(&format!("/v1/reach/{device}"))
    }

    /// A guest's stream asked for `nameplate` (`/v1/pair/<nameplate>`): refused as the relay
    /// refuses one (`4404 no_pairing`) when no machine says it holds the nameplate now.
    ///
    /// # Errors
    /// A [`Failure`] naming the refusal, or as [`Relay::stream`].
    pub fn pair_stream(&self, nameplate: &str) -> Result<StreamEnd, Failure> {
        if !self.pairings().iter().any(|held| held == nameplate) {
            return Err(Failure("4404 no_pairing".to_owned()));
        }
        self.case_stream(&format!("/v1/pair/{nameplate}"))
    }

    /// The device of the newest open link.
    fn newest_link(&self) -> Result<String, Failure> {
        let device = self.handle.block_on(async {
            let state = self.front.state().await;
            let links = state
                .open
                .iter()
                .rev()
                .filter(|(_, open)| open.kind == Kind::Link);
            links
                .filter_map(|(id, _)| state.who(*id))
                .map(|(_, device)| device)
                .next()
        });
        device.ok_or_else(|| Failure(format!("no link is open: {:?}", self.dials())))
    }

    /// The case's own stream on `path`, numbered by the front as a client's.
    fn case_stream(&self, path: &str) -> Result<StreamEnd, Failure> {
        let mark = format!("case-{}", self.front_seen_count());
        let address = format!("127.0.0.1:{}", self.port);
        let headers = [(CASE_HEADER, mark.clone())];
        let ws = self
            .handle
            .block_on(stream::open(&address, &format!("{PATH}{path}"), &headers))?
            .map_err(|status| Failure(format!("{path}: answered {status}")))?;
        let number = self
            .handle
            .block_on(self.front.until(|state| state.cases.get(&mark).copied()));
        Ok(StreamEnd::bridge(ws, number, self.handle.clone()))
    }

    /// A mark no other case stream of this relay has.
    fn front_seen_count(&self) -> usize {
        self.handle
            .block_on(async { self.front.state().await.cases.len() })
    }
}

impl Drop for Relay {
    fn drop(&mut self) {
        let _stopped = self.stop.send(true);
    }
}
