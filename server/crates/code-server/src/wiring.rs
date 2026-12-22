//! Composition root wiring for `code-server`: reads the two session secrets from the
//! environment, builds both bounded contexts, connects them through the in-process bridge
//! (`InProcessRelay` + `RelayEvents`), and exposes both `Arc<Relay>` and `Arc<App>`.

use crate::bridge::{InProcessRelay, RelayEvents};
use crate::config::Config;
use crate::store::Stores;
use relay_application::{Gate, GateConfig, GatePorts, Pages, TrustLog};
use relay_crypto::{AccessTokenReader, Ed25519Sha256, MonotonicTicks, OsEntropy, SystemClock};
use relay_domain::{Address, ClientId, DeviceId, EnrollRules, Limits, Policy, Rate, Span, Timing};
use relay_http::{Relay, RelayPorts, Settings as RelaySettings, WatchSettings};
use relay_issuer::IssuerJwks;
use session_application::{Ports, SessionService, Settings as SessionSettings};
use session_crypto::{OsRandomness, Seal, Sha256Digests, SystemClock as SessionClock};
use session_domain::{Life, Seconds};
use session_http::App;
use session_upstream::{HttpIssuer, IssuerConfig};
use std::fmt;
use std::sync::Arc;
use std::time::Duration;

const CLIENT_SECRET_VAR: &str = "SESSION_SERVER_CLIENT_SECRET";
const SEAL_KEY_VAR: &str = "SESSION_SERVER_SEAL_KEY";

/// Secrets read strictly from the environment (never from config files).
pub(crate) struct Secrets {
    client_secret: String,
    seal: Seal,
}

/// Missing or invalid secret (values are never included in error text).
#[derive(Debug)]
pub(crate) enum SecretError {
    Missing(&'static str),
    BadKey,
}

impl fmt::Display for SecretError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing(name) => write!(f, "{name} is not set"),
            Self::BadKey => write!(f, "{SEAL_KEY_VAR} is not 32 bytes as base64url"),
        }
    }
}

impl std::error::Error for SecretError {}

impl Secrets {
    /// Reads required secrets using `env`.
    pub(crate) fn read(env: impl Fn(&str) -> Option<String>) -> Result<Self, SecretError> {
        let client_secret =
            env(CLIENT_SECRET_VAR).ok_or(SecretError::Missing(CLIENT_SECRET_VAR))?;
        let key = env(SEAL_KEY_VAR).ok_or(SecretError::Missing(SEAL_KEY_VAR))?;
        let seal = Seal::from_base64url(&key).map_err(|_bad| SecretError::BadKey)?;
        Ok(Self {
            client_secret,
            seal,
        })
    }
}

/// Builds the wired relay and session application sharing this process.
pub(crate) fn build(
    config: &Config,
    secrets: Secrets,
    stores: &Stores,
) -> Result<(Arc<Relay>, Arc<App>), Box<dyn std::error::Error>> {
    let relay = build_relay(config, stores)?;
    let session = build_session(config, secrets, stores, Arc::clone(&relay))?;
    Ok((relay, session))
}

fn build_relay(config: &Config, stores: &Stores) -> Result<Arc<Relay>, Box<dyn std::error::Error>> {
    let r = &config.relay;
    let policy = relay_policy(config)?;
    let t = &config.relay_timing;
    let ticks = Arc::new(MonotonicTicks::new());
    let gate = Gate::new(
        GateConfig {
            policy,
            proof: Span::from_secs(t.proof),
            keys_refetch: Span::from_secs(t.keys_refetch),
        },
        GatePorts {
            clock: Arc::new(SystemClock),
            ticks: Arc::clone(&ticks) as _,
            entropy: Arc::new(OsEntropy),
            crypto: Arc::new(Ed25519Sha256),
            reader: Arc::new(AccessTokenReader),
            issuer: Arc::new(IssuerJwks::new(&config.issuer)?),
        },
    );
    let settings = relay_settings(config);
    let pages = Pages::new(
        r.pages
            .iter()
            .flat_map(|p| p.origins.iter().map(|o| (p.client.clone(), o.clone())))
            .collect(),
        Arc::clone(&ticks) as _,
        Arc::new(OsEntropy),
        Arc::new(Ed25519Sha256),
    );
    let ports = RelayPorts {
        gate,
        clock: Arc::new(SystemClock),
        ticks,
        entropy: Arc::new(OsEntropy),
        trust: TrustLog::new(
            Arc::clone(&stores.trust),
            Arc::new(Ed25519Sha256),
            Arc::new(SystemClock),
        ),
        pages,
    };
    let watch = WatchSettings {
        wait: Span::from_secs(t.computers_wait),
        per_account: config.limits.computers_held,
    };
    let proxies = r.proxies()?;
    Ok(Relay::configured(settings, ports, watch, proxies))
}

fn relay_policy(config: &Config) -> Result<Policy, Box<dyn std::error::Error>> {
    let r = &config.relay;
    let address = Address::parse(&r.url).ok_or("relay.url was checked when read")?;
    let clients = r.clients.iter().map(ClientId::new).collect();
    let mcp_resources: Vec<Address> = r
        .mcp
        .resources
        .iter()
        .map(|u| Address::parse(u).ok_or("mcp.resources was checked when read"))
        .collect::<Result<_, _>>()?;
    let mcp_devices = r
        .mcp
        .devices
        .iter()
        .map(|d| DeviceId::parse(d).ok_or("mcp.devices was checked when read"))
        .collect::<Result<_, _>>()?;
    Ok(Policy {
        issuer: config.issuer.clone(),
        address,
        clients,
        pages: r.pages.iter().map(|p| ClientId::new(&p.client)).collect(),
        mcp_resources,
        mcp_devices,
    })
}

fn relay_settings(config: &Config) -> RelaySettings {
    let (l, t) = (&config.limits, &config.relay_timing);
    RelaySettings {
        limits: Limits {
            streams_per_device: l.streams_per_device,
            machines_per_account: l.machines_per_account,
        },
        rate: Rate {
            per_second: l.bytes_per_second,
            burst: l.burst_bytes,
        },
        max_frame: l.max_frame_bytes,
        liveness: Timing {
            ping: Span::from_secs(t.ping),
            silence: Span::from_secs(t.silence),
        },
        hello: Span::from_secs(t.hello),
        pairing: Span::from_secs(t.pairing),
        restart_spread: Span::from_secs(t.restart_spread),
        connections: l.connections,
        enroll: EnrollRules {
            request_ttl: Span::from_secs(t.enroll_request),
            window: Span::from_secs(t.enroll_window),
            block: Span::from_secs(t.enroll_block),
            requests_most: l.enroll_requests,
            requests_per_device_most: l.enroll_requests_per_device,
            refusals_most: l.enroll_refusals,
            reveal: Span::from_secs(t.enroll_reveal),
            outcome: Span::from_secs(t.enroll_outcome),
        },
    }
}

fn build_session(
    config: &Config,
    secrets: Secrets,
    stores: &Stores,
    relay: Arc<Relay>,
) -> Result<Arc<App>, Box<dyn std::error::Error>> {
    let s = &config.session;
    let t = &config.session_timing;
    let issuer = HttpIssuer::new(IssuerConfig {
        issuer: config.issuer.clone(),
        client: s.client.clone(),
        secret: secrets.client_secret,
        redirect_uri: format!("{}{}/callback", s.origin, s.path),
        deadline: Duration::from_secs(t.upstream),
        keys_refetch: Duration::from_secs(t.keys_refetch),
    })?;
    let ports = Ports {
        clock: Arc::new(SessionClock),
        random: Arc::new(OsRandomness),
        digests: Arc::new(Sha256Digests),
        sealer: Arc::new(secrets.seal),
        store: Arc::clone(&stores.sessions),
        issuer: Arc::new(issuer),
        relay: Arc::new(InProcessRelay::new(Arc::clone(&relay), s.origin.clone())),
    };
    let settings = SessionSettings {
        issuer: config.issuer.clone(),
        client: s.client.clone(),
        relay: config.relay.url.clone(),
        flow: Seconds::new(t.flow),
        life: Life {
            idle: Seconds::new(t.idle),
            max: Seconds::new(t.max),
        },
        profile: Seconds::new(t.profile),
        // Three times the issuer's deadline: a live exchange is never taken over.
        lease: Seconds::new(t.upstream.saturating_mul(3)),
    };
    let service =
        SessionService::new(ports, settings).with_events(Arc::new(RelayEvents::new(relay)));
    Ok(App::new(service, &s.origin))
}
