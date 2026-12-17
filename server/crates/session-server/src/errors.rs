//! Errors to Sentry, when the deployment names a project in `SESSION_SENTRY_DSN`: the log's `error`
//! events, panics, and why the session service stopped. Without the variable nothing is sent and no client
//! is made. No personal data goes with an event (R13): no IP, no cookies, no request bodies
//! (`send_default_pii` stays off, and no request is ever attached: nothing hands one to the
//! client), and nothing below `error` is sent, so no line naming a request goes as a breadcrumb.

use sentry::types::Dsn;

/// The environment variable that names the Sentry project.
pub(crate) const DSN_VAR: &str = "SESSION_SENTRY_DSN";

/// A DSN that does not parse: the binary refuses to start rather than run unwatched by mistake.
#[derive(Debug)]
pub(crate) struct BadDsn(String);

impl std::fmt::Display for BadDsn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{DSN_VAR} is not a Sentry DSN: {}", self.0)
    }
}

impl std::error::Error for BadDsn {}

/// The client for `dsn` (the variable's value, if set); kept alive for the whole run, and on drop
/// it sends what is queued.
pub(crate) fn start(dsn: Option<String>) -> Result<Option<sentry::ClientInitGuard>, BadDsn> {
    let Some(dsn) = dsn.filter(|d| !d.trim().is_empty()) else {
        return Ok(None);
    };
    let dsn: Dsn = dsn.trim().parse().map_err(|e| BadDsn(format!("{e}")))?;
    let mut options = sentry::ClientOptions::new();
    options.dsn = Some(dsn);
    options.release = Some(concat!("session-server@", env!("CARGO_PKG_VERSION")).into());
    options.send_default_pii = false;
    options.attach_stacktrace = true;
    Ok(Some(sentry::init(options)))
}

/// The layer that sends the log's `error` events to Sentry as error events; nothing below
/// `error` is sent.
pub(crate) fn log_layer<S>() -> impl tracing_subscriber::Layer<S>
where
    S: tracing::Subscriber + for<'a> tracing_subscriber::registry::LookupSpan<'a>,
{
    use tracing_subscriber::Layer as _;
    sentry::integrations::tracing::ErrorLayer::new()
        .with_filter(tracing_subscriber::filter::LevelFilter::ERROR)
}

/// Why the binary stopped, sent as an error event before the client is dropped.
pub(crate) fn stopped(e: &(dyn std::error::Error + 'static)) {
    sentry::capture_error(e);
}

#[cfg(test)]
#[path = "errors_tests.rs"]
mod tests;
