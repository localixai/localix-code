//! Structured log lines for `code-server` lifecycle events. Never logs secrets, tokens, cookies,
//! or personal data (R13).

use std::net::SocketAddr;

pub(crate) fn keys_not_warm() {
    tracing::warn!("issuer keys could not be fetched at startup; will fetch on first request");
}

pub(crate) fn serving(public: SocketAddr, metrics: SocketAddr) {
    tracing::info!(%public, %metrics, "code-server listening");
}

pub(crate) fn draining() {
    tracing::info!("draining connections");
}

pub(crate) fn stopped(drained: bool, closed: bool) {
    tracing::info!(drained, closed, "code-server stopped");
}

pub(crate) fn accept_failed(error: &std::io::Error) {
    tracing::warn!(%error, "accept failed");
}

pub(crate) fn no_sigterm(error: &std::io::Error) {
    tracing::warn!(%error, "could not install SIGTERM handler; waiting for SIGINT only");
}

pub(crate) fn lock_lost() {
    tracing::error!("the connection holding the one-process lock ended; draining to stop");
}
