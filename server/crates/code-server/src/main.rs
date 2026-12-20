//! Unified Localix Code server binary:
//! - `code-server --config <file.toml>` runs both the relay and browser session service in one
//!   process with an in-process bridge, separate Postgres roles/pools, one process per database
//!   (`single.rs`), and graceful shutdown.
//! - `code-server migrate` brings both Postgres schemas (`relay` and `session`) to head using
//!   `CODE_SERVER_DATABASE_OWNER_URL`.

mod bridge;
mod config;
mod conn;
mod dispatch;
mod errors;
mod metrics;
mod ready;
mod serve;
mod single;
mod store;
mod tracked;
mod trail;
mod wiring;

use std::net::SocketAddr;
use std::process::ExitCode;
use std::time::Duration;
use tracing_subscriber::Layer as _;
use tracing_subscriber::layer::SubscriberExt as _;
use tracing_subscriber::util::SubscriberInitExt as _;

fn main() -> ExitCode {
    let sentry = match errors::start(env(errors::DSN_VAR)) {
        Ok(client) => client,
        Err(e) => return report(&e),
    };
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::fmt::layer()
                .with_writer(std::io::stderr)
                .with_ansi(false)
                .with_filter(tracing_subscriber::filter::LevelFilter::INFO),
        )
        .with(sentry.as_ref().map(|_| errors::log_layer()))
        .init();
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            if sentry.is_some() {
                errors::stopped(e.as_ref());
            }
            report(e.as_ref())
        }
    }
}

#[expect(
    clippy::disallowed_methods,
    reason = "the composition root reads configuration secrets and DSN once at start"
)]
fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

#[expect(
    clippy::print_stderr,
    reason = "the binary reports why it stopped on stderr"
)]
fn report(e: &dyn std::error::Error) -> ExitCode {
    eprintln!("code-server: {e}");
    let mut cause = e.source();
    while let Some(c) = cause {
        eprintln!("  caused by: {c}");
        cause = c.source();
    }
    ExitCode::FAILURE
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let command = config::command_from(std::env::args().skip(1))?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    match command {
        config::Command::Serve(path) => {
            let config = config::Config::read(&path)?;
            let secrets = wiring::Secrets::read(env)?;
            runtime.block_on(start(config, secrets))
        }
        config::Command::Migrate => runtime.block_on(store::migrate(env)),
    }
}

async fn start(
    config: config::Config,
    secrets: wiring::Secrets,
) -> Result<(), Box<dyn std::error::Error>> {
    let stores = store::open(&config.store, env).await?;
    let (relay, session) = wiring::build(&config, secrets, &stores)?;
    let listeners = bind(&config)?;
    if !relay.warm().await {
        trail::keys_not_warm();
    }
    trail::serving(config.bind, config.metrics_bind);
    let drain = Duration::from_secs(config.relay_timing.drain);
    let served = serve::Served {
        relay,
        session,
        auth_path: config.session.path,
        held: stores.held,
    };
    serve::serve(listeners, served, drain).await?;
    Ok(())
}

/// The listeners `config` names: public and metrics.
fn bind(config: &config::Config) -> std::io::Result<serve::Listeners> {
    Ok(serve::Listeners {
        public: listen(config.bind)?,
        metrics: listen(config.metrics_bind)?,
    })
}

/// How many connections may wait to be accepted: a reconnect storm (every machine coming back
/// after a restart) overflows the system's default of 128, and each SYN dropped costs its client
/// a second's retransmit.
const BACKLOG: u32 = 511;

/// A listener on `address` with the backlog above.
fn listen(address: SocketAddr) -> std::io::Result<tokio::net::TcpListener> {
    let socket = if address.is_ipv4() {
        tokio::net::TcpSocket::new_v4()?
    } else {
        tokio::net::TcpSocket::new_v6()?
    };
    socket.set_reuseaddr(true)?;
    socket.bind(address)?;
    socket.listen(BACKLOG)
}
