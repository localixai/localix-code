//! The listeners: one HTTP/1 connection per client on the public address, `GET /metrics` on the
//! loopback one, until SIGTERM or SIGINT. Every request is short, so a stop needs no drain: the
//! orchestrator stops sending before the signal, and what is in flight ends with the process.

use crate::trail;
use session_http::App;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::time::timeout;

/// How long the listeners pause after a failed accept.
const ACCEPT_PAUSE: Duration = Duration::from_millis(50);

/// Serves `app` under `path` until a signal.
pub(crate) async fn serve(public: TcpListener, metrics: TcpListener, app: &Arc<App>, path: &str) {
    tokio::select! {
        () = accept(&public, &metrics, app, path) => {}
        () = stopped() => {}
    }
}

/// Takes connections on both listeners for as long as it is polled.
async fn accept(public: &TcpListener, metrics: &TcpListener, app: &Arc<App>, path: &str) {
    let (endpoints, counters) = (
        session_http::router(app, path),
        session_http::metrics_router(app),
    );
    loop {
        let (taken, router) = tokio::select! {
            taken = public.accept() => (taken, &endpoints),
            taken = metrics.accept() => (taken, &counters),
        };
        match taken {
            Ok((stream, _peer)) => session_http::connection(stream, router.clone()),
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
