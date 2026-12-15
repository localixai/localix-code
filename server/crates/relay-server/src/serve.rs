//! The listeners: one HTTP/1 connection per client, upgradable to a WebSocket, on the public
//! address; `GET /metrics` on the loopback one. A signal (SIGTERM, or SIGINT) drains
//! (docs/RELAY.md, "Restarts"): links are told `restarting` and closed, new sockets refused `503`,
//! streams given up to the drain time to end, then what is left is closed `1012`.

use crate::trail;
use relay_http::{Peer, Phase, Relay};
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::time::timeout;

/// How long the last close frames may take after the drain.
const CLOSING: Duration = Duration::from_secs(10);
/// How long the listeners pause after a failed accept.
const ACCEPT_PAUSE: Duration = Duration::from_millis(50);

/// Serves until a signal, then drains for at most `drain` while the listeners still answer, so a
/// socket that arrives in the drain is refused `503` at once rather than left unanswered.
pub(crate) async fn serve(
    public: TcpListener,
    metrics: TcpListener,
    relay: Arc<Relay>,
    drain: Duration,
) {
    let stop = async {
        stopped().await;
        wind_down(&relay, drain).await;
    };
    tokio::select! {
        () = accept(&public, &metrics, &relay) => {}
        () = stop => {}
    }
}

/// The drain: links told and closed, new sockets refused, streams given `drain` to end, then
/// what is left closed `1012`.
async fn wind_down(relay: &Relay, drain: Duration) {
    trail::draining();
    relay.enter(Phase::Draining);
    let drained = timeout(drain, relay.idle()).await.is_ok();
    relay.enter(Phase::Closing);
    let closed = drained || timeout(CLOSING, relay.idle()).await.is_ok();
    trail::stopped(drained, closed);
}

/// Takes connections on both listeners for as long as it is polled.
async fn accept(public: &TcpListener, metrics: &TcpListener, relay: &Arc<Relay>) {
    let (endpoints, counters) = (relay.router(), relay.metrics_router());
    loop {
        let (taken, router) = tokio::select! {
            taken = public.accept() => (taken, &endpoints),
            taken = metrics.accept() => (taken, &counters),
        };
        match taken {
            Ok((stream, peer)) => relay_http::connection(stream, router.clone(), Peer(peer.ip())),
            Err(error) => refused(&error).await,
        }
    }
}

/// A failed accept: most are one connection's (reset before it was taken) and need nothing; out
/// of descriptors, the listener waits a moment for some to close rather than spin.
async fn refused(error: &std::io::Error) {
    trail::accept_failed(error);
    let _waited = timeout(ACCEPT_PAUSE, std::future::pending::<()>()).await;
}

/// Resolves on SIGTERM or SIGINT.
async fn stopped() {
    let interrupt = tokio::signal::ctrl_c();
    match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
        Ok(mut terminate) => {
            tokio::select! {
                _ = interrupt => {}
                _ = terminate.recv() => {}
            }
        }
        Err(error) => {
            trail::no_sigterm(&error);
            let _interrupted = interrupt.await;
        }
    }
}
