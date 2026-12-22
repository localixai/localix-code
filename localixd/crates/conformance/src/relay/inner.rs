//! Localix Code's relay itself (`server/`), served in the process on a loopback port: the real
//! gate, presence, trust logs and enrollment, with the operating system's clocks and randomness,
//! the trust logs in memory, and the fake issuer's key as the issuer's published keys
//! ([`crate::issuer::issuer_keys`]). Only the front ([`super::front`]) dials it.

use super::Options;
use crate::Failure;
use relay_application::{Gate, GateConfig, GatePorts, Pages, TrustLog, TrustStore};
use relay_crypto::{AccessTokenReader, Ed25519Sha256, MonotonicTicks, OsEntropy, SystemClock};
use relay_domain::{Address, ClientId, DeviceId, EnrollRules, Limits, Policy, Rate, Span, Timing};
use relay_http::{Peer, Relay, RelayPorts, Settings};
use relay_memory::MemoryTrust;
use relay_testkit::Published;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::watch;

/// The client of the app's pages, the one pages' client the rig serves.
const PAGES: &str = "localix-web";

/// The relay's settings: production's limits and times (docs/RELAY.md, "Configuration"), but the
/// enrolment's waits a case may shorten.
fn settings(options: &Options) -> Settings {
    let span =
        |wait: Duration| Span::from_millis(u64::try_from(wait.as_millis()).unwrap_or(u64::MAX));
    Settings {
        limits: Limits {
            streams_per_device: 32,
            // Twice the relay's own: it bounds an account's enrolling pages too, and a case fills a
            // machine's 16 requests with pages and asks once more.
            machines_per_account: 32,
        },
        rate: Rate {
            per_second: 8 * 1024 * 1024,
            burst: 32 * 1024 * 1024,
        },
        max_frame: 32 * 1024 * 1024,
        liveness: Timing {
            ping: Span::from_secs(15),
            silence: Span::from_secs(60),
        },
        hello: Span::from_secs(10),
        pairing: Span::from_secs(10),
        restart_spread: Span::from_secs(10),
        connections: 10_000,
        enroll: EnrollRules {
            request_ttl: span(options.whole),
            window: Span::from_secs(600),
            block: Span::from_secs(3600),
            // Many requests, as the local stand allows, unless a case lowers it: a case enrols
            // page after page.
            requests_most: options.requests,
            requests_per_device_most: options.requests,
            refusals_most: 3,
            reveal: span(options.step),
            outcome: Span::from_secs(600),
        },
    }
}

/// The relay for `address` (the front's: the tokens' `aud` and the proofs' binding), its trust
/// logs in `store`.
fn relay(options: &Options, address: &str, store: Arc<MemoryTrust>) -> Result<Arc<Relay>, Failure> {
    let address = Address::parse(address)
        .ok_or_else(|| Failure(format!("not a relay address: {address}")))?;
    let mcp_resources: Vec<Address> = options
        .mcp_servers
        .iter()
        .map(|(url, _)| {
            Address::parse(url)
                .ok_or_else(|| Failure(format!("not an mcp resource address: {url}")))
        })
        .collect::<Result<_, _>>()?;
    let mcp_devices: Vec<DeviceId> = options
        .mcp_servers
        .iter()
        .map(|(_, id)| DeviceId::parse(id).ok_or_else(|| Failure(format!("not a device id: {id}"))))
        .collect::<Result<_, _>>()?;
    let policy = Policy {
        issuer: options.issuer.clone(),
        address,
        clients: vec![ClientId::new("localixd")],
        pages: vec![ClientId::new(PAGES)],
        mcp_resources,
        mcp_devices,
    };
    let ticks = Arc::new(MonotonicTicks::new());
    let ports = GatePorts {
        clock: Arc::new(SystemClock),
        ticks: Arc::clone(&ticks) as _,
        entropy: Arc::new(OsEntropy),
        crypto: Arc::new(Ed25519Sha256),
        reader: Arc::new(AccessTokenReader),
        issuer: Arc::new(Published(crate::issuer::issuer_keys())),
    };
    let gate = Gate::new(
        GateConfig {
            policy,
            proof: Span::from_secs(10),
            keys_refetch: Span::from_secs(30),
        },
        ports,
    );
    // Every origin the options give is served for the app's pages' client.
    let origins = (options.web.iter())
        .map(|origin| (PAGES.to_owned(), origin.clone()))
        .collect();
    let pages = Pages::new(
        origins,
        Arc::clone(&ticks) as _,
        Arc::new(OsEntropy),
        Arc::new(Ed25519Sha256),
    );
    let store: Arc<dyn TrustStore> = store;
    let trust = TrustLog::new(store, Arc::new(Ed25519Sha256), Arc::new(SystemClock));
    let ports = RelayPorts {
        gate,
        clock: Arc::new(SystemClock),
        ticks,
        entropy: Arc::new(OsEntropy),
        trust,
        pages,
    };
    Ok(Relay::new(settings(options), ports))
}

/// Serves the relay for `address` on a free loopback port until `stop` says so: the port.
pub(super) async fn serve(
    options: &Options,
    address: &str,
    store: Arc<MemoryTrust>,
    mut stop: watch::Receiver<bool>,
) -> Result<u16, Failure> {
    let relay = relay(options, address, store)?;
    if !relay.warm().await {
        return Err(Failure(
            "the relay could not read the fake issuer's key".into(),
        ));
    }
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|error| Failure(format!("the relay's port: {error}")))?;
    let port = listener
        .local_addr()
        .map_err(|error| Failure(format!("the relay's port: {error}")))?
        .port();
    let router = relay.router();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = stop.changed() => return,
                taken = listener.accept() => {
                    if let Ok((stream, peer)) = taken {
                        relay_http::connection(stream, router.clone(), Peer(peer.ip()));
                    }
                }
            }
        }
    });
    Ok(port)
}
