//! The session binary: `session-server --config <file.toml>` reads the configuration
//! (docs/SESSION.md, "Configuration") and the two secrets from the environment, wires the
//! adapters, and serves the endpoints and the metrics until SIGTERM or SIGINT; `session-server
//! migrate` brings the Postgres store to head with the owner's URL and stops. It is the
//! composition root: the one place that reads the arguments, the environment and the file,
//! starts the runtime, and sends errors to Sentry when the deployment names a project
//! (`errors.rs`).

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
    eprintln!("session-server: {e}");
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
        config::Command::Migrate => runtime.block_on(store::migrate(|| env(store::OWNER_URL_VAR))),
    }
}

#[expect(
    clippy::disallowed_methods,
    reason = "the composition root reads the secrets and a database URL, once, at start"
)]
fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

async fn start(
    config: config::Config,
    secrets: wiring::Secrets,
) -> Result<(), Box<dyn std::error::Error>> {
    let store = store::open(&config.store, || env(store::DATABASE_URL_VAR)).await?;
    let app = wiring::app(&config, secrets, store)?;
    let public = tokio::net::TcpListener::bind(config.bind).await?;
    let metrics = tokio::net::TcpListener::bind(config.metrics_bind).await?;
    trail::serving(config.bind, config.metrics_bind);
    serve::serve(public, metrics, &app, &config.path).await;
    trail::stopping();
    Ok(())
}
