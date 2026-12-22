//! The relay's shared state: the gate, presence with the adapter's handles, the trust logs,
//! enrollment, the account's computers, the pages' origins, tickets and enrolment sockets, the devices' fates, the settings, the clocks, the counters, the bound on open
//! sockets, and the phase a shutdown moves through. A
//! shutdown first drains (links are told `restarting` and closed `1012`, spares closed, new
//! sockets refused `503`, streams left to end), then closes what is left `1012`.

use crate::fate::Fates;
use crate::held::HeldWs;
use crate::metrics::Metrics;
use crate::page_sockets::PageSockets;
use crate::proxy::TrustedProxies;
use crate::routes;
use crate::watches::Watches;
use axum::Router;
use relay_application::Clock;
use relay_application::{
    Admitted, Computers, Enrolling, Entropy, Gate, Pages, Presence, Ticks, TrustLog,
};
use relay_domain::{
    DeviceId, EnrollRules, Handles, Limits, Proven, Rate, Span, StreamId, Sub, Timing,
};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Semaphore, mpsc, oneshot, watch};

/// The relay's numbers (docs/RELAY.md, "Limits").
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Settings {
    /// Streams per device and machines per account.
    pub limits: Limits,
    /// Each device's byte budget.
    pub rate: Rate,
    /// The largest frame on a stream, in bytes.
    pub max_frame: usize,
    /// Pings and the silence that ends a socket.
    pub liveness: Timing,
    /// How long a link has to say hello.
    pub hello: Span,
    /// How long a client waits for the machine to dial its stream.
    pub pairing: Span,
    /// The spread of the delays a restart asks machines to wait.
    pub restart_spread: Span,
    /// The most WebSockets open at once.
    pub connections: usize,
    /// Enrollment's request life, windows and limits.
    pub enroll: EnrollRules,
}

/// How the account's computers are watched (docs/RELAY.md, "Computers"): how long a request
/// waiting for the list to change is held at most, and how many an account may hold at once.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WatchSettings {
    /// The longest a request is held.
    pub wait: Span,
    /// The most requests an account holds at once.
    pub per_account: usize,
}

impl Default for WatchSettings {
    /// 25 seconds, under the idle limit of the proxies in front; 8 an account.
    fn default() -> Self {
        Self {
            wait: Span::from_secs(25),
            per_account: 8,
        }
    }
}

/// What the relay is built from.
pub struct RelayPorts {
    /// Admission.
    pub gate: Gate,
    /// The wall clock, for a link's `since`.
    pub clock: Arc<dyn Clock>,
    /// The relay's clock.
    pub ticks: Arc<dyn Ticks>,
    /// Stream ids and restart delays.
    pub entropy: Arc<dyn Entropy>,
    /// The accounts' trust logs.
    pub trust: TrustLog,
    /// The origins of the pages served and their tickets (docs/RELAY.md, "Pages").
    pub pages: Pages,
}

/// Where the relay is in its life.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    /// Taking sockets.
    Serving,
    /// Refusing new sockets; links and spares are ended, streams left to end.
    Draining,
    /// Ending every socket.
    Closing,
}

/// What the link task is asked to do.
#[derive(Debug)]
pub(crate) enum LinkCmd {
    /// Send `{"open":"<id>"}`.
    Open(StreamId),
    /// Send `{"throttled":…}`.
    Throttled(Span),
    /// A newer link of the device took this one's place.
    Replaced,
    /// Send this text frame: the log's tip, or an enrollment step.
    Text(String),
}

/// Who a socket is: its device, proven, and the token it was admitted by.
#[derive(Clone, Debug)]
pub(crate) struct Who {
    pub(crate) proven: Proven,
    pub(crate) admitted: Admitted,
}

/// A client's socket handed to the machine's spare, with the `exp` of the token it came by (`None`
/// for a guest) and the relay's word on it, decided when the stream was paired.
pub(crate) struct Joining {
    pub(crate) socket: HeldWs,
    /// The account the stream was paired in.
    pub(crate) account: Sub,
    pub(crate) client: DeviceId,
    pub(crate) exp: Option<u64>,
    /// What the machine is told of the client before any of its bytes.
    pub(crate) word: relay_domain::ClientWord,
}

/// The adapter's handles in the registry.
pub(crate) struct Sockets;

impl Handles for Sockets {
    type Link = mpsc::Sender<LinkCmd>;
    type Spare = oneshot::Sender<Joining>;
    type Deliver = oneshot::Sender<(HeldWs, u64)>;
}

/// The relay.
pub struct Relay {
    pub(crate) gate: Gate,
    pub(crate) presence: Presence<Sockets>,
    pub(crate) trust: TrustLog,
    pub(crate) enrolling: Enrolling,
    /// The account's computers, a row per machine that outlives its link.
    pub(crate) computers: Computers,
    /// The requests held until the account's computers change.
    pub(crate) watches: Watches,
    /// The longest one is held.
    pub(crate) wait: Span,
    pub(crate) pages: Pages,
    /// The enrolment sockets of pages, by device: where the steps for a page go.
    pub(crate) page_sockets: PageSockets,
    pub(crate) fates: Fates,
    /// Serializes a link's row and a computer's forget per account.
    pub(crate) account_locks: crate::locks::AccountLocks,
    pub(crate) settings: Settings,
    pub(crate) trusted_proxies: TrustedProxies,
    pub(crate) clock: Arc<dyn Clock>,
    pub(crate) ticks: Arc<dyn Ticks>,
    pub(crate) metrics: Metrics,
    pub(crate) open: Arc<Semaphore>,
    pub(crate) phase: watch::Sender<Phase>,
}

impl Relay {
    /// A relay with `settings` over `ports`, its computers watched by the defaults.
    #[must_use]
    pub fn new(settings: Settings, ports: RelayPorts) -> Arc<Self> {
        Self::watched(settings, ports, WatchSettings::default())
    }

    /// A relay with `settings` over `ports`, its computers watched by `watch`.
    #[must_use]
    pub fn watched(settings: Settings, ports: RelayPorts, watch: WatchSettings) -> Arc<Self> {
        Self::configured(settings, ports, watch, TrustedProxies::default())
    }

    /// A relay with `settings` over `ports`, `watch`, and `trusted_proxies`.
    #[must_use]
    pub fn configured(
        settings: Settings,
        ports: RelayPorts,
        watch: WatchSettings,
        trusted_proxies: TrustedProxies,
    ) -> Arc<Self> {
        let presence = Presence::new(
            settings.limits,
            settings.rate,
            Arc::clone(&ports.ticks),
            ports.entropy,
        );
        let enrolling = Enrolling::new(
            settings.enroll,
            ports.trust.store(),
            Arc::clone(&ports.clock),
        );
        let computers = Computers::new(
            ports.trust.store(),
            Arc::clone(&ports.clock),
            settings.limits.machines_per_account,
        );
        Arc::new(Self {
            gate: ports.gate,
            presence,
            trust: ports.trust,
            enrolling,
            computers,
            watches: Watches::new(watch.per_account),
            wait: watch.wait,
            pages: ports.pages,
            page_sockets: PageSockets::new(settings.limits.machines_per_account),
            fates: Fates::default(),
            account_locks: crate::locks::AccountLocks::default(),
            settings,
            trusted_proxies,
            clock: ports.clock,
            ticks: ports.ticks,
            metrics: Metrics::default(),
            open: Arc::new(Semaphore::new(settings.connections)),
            phase: watch::Sender::new(Phase::Serving),
        })
    }

    /// The bound on concurrent open WebSockets configured on this relay.
    #[must_use]
    pub const fn max_connections(&self) -> usize {
        self.settings.connections
    }

    /// The public endpoints, under the path of the relay's address (`/relay/v1/link`); any
    /// other path is `404`.
    pub fn router(self: &Arc<Self>) -> Router {
        let endpoints = routes::public(Arc::clone(self)).layer(
            axum::middleware::from_fn_with_state(Arc::clone(self), crate::origin::guard),
        );
        match self.gate.path() {
            "" => endpoints,
            path => Router::new()
                .nest(path, endpoints)
                .fallback(|| async { routes::not_found() }),
        }
    }

    /// Renders the relay's Prometheus metrics as text.
    #[must_use]
    pub fn metrics_text(&self) -> String {
        self.metrics
            .render(self.presence.machine_count(), self.watches.held())
    }

    /// The longest one write to a socket may take: a peer that takes no byte for as long as the
    /// silence is as gone as one that says nothing.
    pub(crate) const fn write_limit(&self) -> Duration {
        Duration::from_millis(self.settings.liveness.silence.millis())
    }

    /// Whether the trust store answers (`GET /v1/ready`).
    pub async fn ready(&self) -> bool {
        self.trust.ready().await.is_ok()
    }

    /// Fetches the issuer's keys ahead of the first socket; whether they are known.
    pub async fn warm(&self) -> bool {
        self.gate.warm().await
    }

    /// Whether it serves as usual: no restart has begun its drain.
    #[must_use]
    pub fn serving(&self) -> bool {
        *self.phase.borrow() == Phase::Serving
    }

    /// Moves to `phase`.
    pub fn enter(&self, phase: Phase) {
        self.phase.send_replace(phase);
    }

    /// Waits until no WebSocket is open.
    pub async fn idle(&self) {
        let all = u32::try_from(self.settings.connections).unwrap_or(u32::MAX);
        // Holding every place means every socket gave its own back; they are let go at once.
        let _all = self.open.acquire_many(all).await;
    }
}
