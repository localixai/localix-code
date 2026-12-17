//! The binary's own log lines: its start and stop, and what goes wrong with its listeners and
//! signals. One function per line keeps the callers' control flow plain.

use std::net::SocketAddr;

/// The listeners are bound and the service serves.
pub(crate) fn serving(bind: SocketAddr, metrics: SocketAddr) {
    tracing::info!(%bind, %metrics, "the session service serves");
}

/// A signal came and the service drains in-flight connections.
pub(crate) fn draining() {
    tracing::info!("a signal came; draining in-flight connections");
}

/// The service stopped after draining.
pub(crate) fn stopped(drained: bool) {
    tracing::info!(drained, "the session service stopped");
}

/// A signal came and the service stops.
pub(crate) fn stopping() {
    tracing::info!("the session service stops");
}

/// A connection could not be accepted.
pub(crate) fn accept_failed(error: &std::io::Error) {
    tracing::warn!(%error, "a connection could not be accepted");
}

/// SIGTERM cannot be watched on this system.
pub(crate) fn no_sigterm(error: &std::io::Error) {
    tracing::warn!(%error, "SIGTERM cannot be watched; SIGINT alone stops the service");
}
