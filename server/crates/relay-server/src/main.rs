//! The relay binary: `relay-server --config <file.toml>` reads the configuration
//! (docs/RELAY.md, "Configuration"), wires the adapters, serves the endpoints and the metrics,
//! and on SIGTERM or SIGINT drains and stops; `relay-server migrate` brings the Postgres store to
//! head with the owner's URL and stops. It is the composition root: the one place that reads the
//! arguments, the environment and the file, starts the runtime, and sends errors to Sentry when
//! the deployment names a project (`errors.rs`).

mod config;
mod errors;
mod serve;
mod store;
mod trail;
mod wiring;

use std::process::ExitCode;
use tracing_subscriber::Layer as _;
use tracing_subscriber::layer::SubscriberExt as _;
use tracing_subscriber::util::SubscriberInitExt as _;

fn main() -> ExitCode {
    // The client lives until main returns, so what it queued is sent before the process ends.
    let sentry = match errors::start(sentry_dsn()) {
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
    reason = "the composition root reads where errors go, once, before anything else"
)]
fn sentry_dsn() -> Option<String> {
    std::env::var(errors::DSN_VAR).ok()
}

#[expect(
    clippy::print_stderr,
    reason = "the binary reports why it stopped on stderr"
)]
fn report(e: &dyn std::error::Error) -> ExitCode {
    eprintln!("relay-server: {e}");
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
            runtime.block_on(start(config))
        }
        config::Command::Migrate => runtime.block_on(store::migrate(|| env(store::OWNER_URL_VAR))),
    }
}

#[expect(
    clippy::disallowed_methods,
    reason = "the composition root reads a database URL, once, for a Postgres store or migrate"
)]
fn env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

fn database_url() -> Option<String> {
    env(store::DATABASE_URL_VAR)
}

async fn start(config: config::Config) -> Result<(), Box<dyn std::error::Error>> {
    let store = store::open(&config.store, database_url).await?;
    let relay = wiring::relay(&config, store)?;
    let public = tokio::net::TcpListener::bind(config.bind).await?;
    let metrics = tokio::net::TcpListener::bind(config.metrics_bind).await?;
    if !relay.warm().await {
        trail::keys_not_warm();
    }
    trail::serving(config.bind, config.metrics_bind);
    let drain = std::time::Duration::from_secs(config.timing.drain);
    serve::serve(public, metrics, relay, drain).await;
    Ok(())
}
