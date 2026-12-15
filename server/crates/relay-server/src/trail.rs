//! The binary's own log lines: its start, its drain and what goes wrong with its listeners and
//! signals. One function per line keeps the callers' control flow plain.

use std::net::SocketAddr;

/// The issuer's keys were not read at start; tokens wait for them.
pub(crate) fn keys_not_warm() {
    tracing::warn!("the issuer's keys could not be fetched yet; tokens wait for them");
}

/// The listeners are bound and the relay serves.
pub(crate) fn serving(bind: SocketAddr, metrics: SocketAddr) {
    tracing::info!(%bind, %metrics, "the relay serves");
}

/// A signal came and the drain starts.
pub(crate) fn draining() {
    tracing::info!("draining");
}

/// The drain ended: whether the streams ended within it, and whether the last closes did.
pub(crate) fn stopped(drained: bool, closed: bool) {
    tracing::info!(drained, closed, "the relay stops");
}

/// A connection could not be accepted.
pub(crate) fn accept_failed(error: &std::io::Error) {
    tracing::warn!(%error, "a connection could not be accepted");
}

/// SIGTERM cannot be watched on this system.
pub(crate) fn no_sigterm(error: &std::io::Error) {
    tracing::warn!(%error, "SIGTERM cannot be watched; SIGINT alone stops the relay");
}
