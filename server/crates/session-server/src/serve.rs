//! The listeners: bounded HTTP/1 connections on the public address, `GET /metrics` on the
//! loopback one, until SIGTERM or SIGINT, then a graceful drain of in-flight connections matching
//! `relay-server`.

use crate::trail;
use session_http::App;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{Semaphore, watch};
use tokio::time::timeout;

/// How long the listeners pause after a failed accept.
const ACCEPT_PAUSE: Duration = Duration::from_millis(50);
/// The most concurrent public TCP connections accepted at once.
const MAX_CONNECTIONS: usize = 4096;
/// The most concurrent loopback metrics TCP connections accepted at once.
const METRICS_CONNECTIONS: usize = 64;
/// How long in-flight HTTP/1 connections are given to finish after SIGTERM/SIGINT.
const DRAIN: Duration = Duration::from_secs(15);

/// Serves `app` under `path` until a signal, then drains in-flight connections.
pub(crate) async fn serve(public: TcpListener, metrics: TcpListener, app: &Arc<App>, path: &str) {
    let conns = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let metrics_conns = Arc::new(Semaphore::new(METRICS_CONNECTIONS));
    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    tokio::select! {
        () = accept(&public, &metrics, app, path, (&conns, &metrics_conns), &shutdown_rx) => {}
        () = stopped() => {}
    }
    wind_down(&conns, &shutdown_tx).await;
}

/// Triggers graceful HTTP/1 shutdown on all active connections and waits up to `DRAIN` for them.
async fn wind_down(conns: &Semaphore, shutdown_tx: &watch::Sender<bool>) {
    trail::draining();
    shutdown_tx.send_replace(true);
    let all = u32::try_from(MAX_CONNECTIONS).unwrap_or(u32::MAX);
    let drained = timeout(DRAIN, conns.acquire_many(all)).await.is_ok();
    trail::stopped(drained);
}

/// Takes connections on both listeners for as long as it is polled.
async fn accept(
    public: &TcpListener,
    metrics: &TcpListener,
    app: &Arc<App>,
    path: &str,
    (conns, metrics_conns): (&Arc<Semaphore>, &Arc<Semaphore>),
    shutdown: &watch::Receiver<bool>,
) {
    let (endpoints, counters) = (
        session_http::router(app, path),
        session_http::metrics_router(app),
    );
    loop {
        let (taken, router, limit) = tokio::select! {
            taken = public.accept() => (taken, &endpoints, conns),
            taken = metrics.accept() => (taken, &counters, metrics_conns),
        };
        match taken {
            Ok((stream, _peer)) => {
                if let Ok(permit) = Arc::clone(limit).try_acquire_owned() {
                    session_http::connection_guarded(
                        stream,
                        router.clone(),
                        permit,
                        shutdown.clone(),
                    );
                }
            }
            Err(error) => refused(&error).await,
        }
    }
}

/// A failed accept: most are one connection's and need nothing; out of descriptors, the
/// listener waits a moment for some to close rather than spin.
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
