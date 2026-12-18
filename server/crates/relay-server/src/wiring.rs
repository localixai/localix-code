//! The relay's wiring: the configuration's values into the domain's types, the adapters into the
//! ports (the wall and monotonic clocks, the operating system's randomness, Ed25519 and the
//! access-token reader, the issuer's keys over HTTPS, the trust logs' store), and the relay built
//! from them.

use crate::config::Config;
use relay_application::{Gate, GateConfig, GatePorts, Pages, TrustLog, TrustStore};
use relay_crypto::{AccessTokenReader, Ed25519Sha256, MonotonicTicks, OsEntropy, SystemClock};
use relay_domain::ClientId;
use relay_domain::{Address, EnrollRules, Limits, Policy, Rate, Span, Timing};
use relay_http::{Relay, RelayPorts, Settings, TrustedProxies, WatchSettings};
use relay_issuer::IssuerJwks;
use std::sync::Arc;

fn policy_of(config: &Config) -> Result<Policy, Box<dyn std::error::Error>> {
    let address = Address::parse(&config.url).ok_or("the url was checked when read")?;
    let clients = config.clients.iter().map(ClientId::new).collect();
    let mcp_resources: Vec<Address> = config
        .mcp
        .resources
        .iter()
        .map(|r| Address::parse(r).ok_or("mcp.resources was checked when read"))
        .collect::<Result<_, _>>()?;
    Ok(Policy {
        issuer: config.issuer.clone(),
        address,
        clients,
        pages: config
            .pages
            .iter()
            .map(|p| ClientId::new(&p.client))
            .collect(),
        mcp_resources,
    })
}

/// The relay of `config`, its trust logs in `store`.
pub(crate) fn relay(
    config: &Config,
    store: Arc<dyn TrustStore>,
) -> Result<Arc<Relay>, Box<dyn std::error::Error>> {
    let policy = policy_of(config)?;
    let t = &config.timing;
    let gate_config = GateConfig {
        policy,
        proof: Span::from_secs(t.proof),
        keys_refetch: Span::from_secs(t.keys_refetch),
    };
    let ticks = Arc::new(MonotonicTicks::new());
    let ports = GatePorts {
        clock: Arc::new(SystemClock),
        ticks: Arc::clone(&ticks) as _,
        entropy: Arc::new(OsEntropy),
        crypto: Arc::new(Ed25519Sha256),
        reader: Arc::new(AccessTokenReader),
        issuer: Arc::new(IssuerJwks::new(&config.issuer)?),
    };
    let gate = Gate::new(gate_config, ports);
    let l = &config.limits;
    let settings = Settings {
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
    };
    let pages = Pages::new(
        config
            .pages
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
        trust: TrustLog::new(store, Arc::new(Ed25519Sha256), Arc::new(SystemClock)),
        pages,
    };
    let proxies = TrustedProxies::parse(&config.trusted_proxies)
        .map_err(|why| format!("trusted_proxies were checked when read: {why}"))?;
    Ok(Relay::configured(settings, ports, watch(config), proxies))
}

/// How the account's computers are watched: `[timing] computers_wait`, `[limits] computers_held`.
fn watch(config: &Config) -> WatchSettings {
    WatchSettings {
        wait: Span::from_secs(config.timing.computers_wait),
        per_account: config.limits.computers_held,
    }
}
