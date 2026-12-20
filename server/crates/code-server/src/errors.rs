//! Errors to Sentry when `CODE_SENTRY_DSN` is set (R13): only `error` events, panics, and fatal
//! stop errors; `send_default_pii` stays off and no request is ever attached.

use sentry::types::Dsn;

/// Environment variable naming the Sentry project.
pub(crate) const DSN_VAR: &str = "CODE_SENTRY_DSN";

/// A DSN that does not parse: the binary refuses to start rather than run unwatched by mistake.
#[derive(Debug)]
pub(crate) struct BadDsn(String);

impl std::fmt::Display for BadDsn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{DSN_VAR} is not a Sentry DSN: {}", self.0)
    }
}

impl std::error::Error for BadDsn {}

/// Starts the Sentry client when `dsn` is non-empty.
pub(crate) fn start(dsn: Option<String>) -> Result<Option<sentry::ClientInitGuard>, BadDsn> {
    let Some(dsn) = dsn.filter(|d| !d.trim().is_empty()) else {
        return Ok(None);
    };
    let dsn: Dsn = dsn.trim().parse().map_err(|e| BadDsn(format!("{e}")))?;
    let mut options = sentry::ClientOptions::new();
    options.dsn = Some(dsn);
    options.release = Some(concat!("code-server@", env!("CARGO_PKG_VERSION")).into());
    options.send_default_pii = false;
    options.attach_stacktrace = true;
    Ok(Some(sentry::init(options)))
}

/// Tracing layer forwarding only `error` events to Sentry.
pub(crate) fn log_layer<S>() -> impl tracing_subscriber::Layer<S>
where
    S: tracing::Subscriber + for<'a> tracing_subscriber::registry::LookupSpan<'a>,
{
    use tracing_subscriber::Layer as _;
    sentry::integrations::tracing::ErrorLayer::new()
        .with_filter(tracing_subscriber::filter::LevelFilter::ERROR)
}

/// Captures why the binary stopped before the client guard drops.
pub(crate) fn stopped(e: &(dyn std::error::Error + 'static)) {
    sentry::capture_error(e);
}

#[cfg(test)]
#[path = "errors_tests.rs"]
mod tests;
