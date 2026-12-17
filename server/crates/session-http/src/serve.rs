//! One HTTP/1 connection served by a router, in a task of its own until it ends, with a deadline
//! for the request's headers and graceful HTTP/1 shutdown on drain.

use axum::Router;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::sync::{OwnedSemaphorePermit, watch};

/// How long a client may take to send its request's headers.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);

/// Serves `stream` by `router` in a task of its own, until the connection ends.
pub fn connection(stream: TcpStream, router: Router) {
    let _nodelay = stream.set_nodelay(true);
    tokio::spawn(async move {
        let mut builder = http1::Builder::new();
        builder
            .timer(TokioTimer::new())
            .header_read_timeout(HEADER_TIMEOUT);
        let service = TowerToHyperService::new(router);
        let _closed = builder
            .serve_connection(TokioIo::new(stream), service)
            .await;
    });
}

/// Serves `stream` by `router` while holding `permit`, triggering HTTP/1 graceful shutdown when
/// `shutdown` becomes `true`.
pub fn connection_guarded(
    stream: TcpStream,
    router: Router,
    permit: OwnedSemaphorePermit,
    mut shutdown: watch::Receiver<bool>,
) {
    let _nodelay = stream.set_nodelay(true);
    tokio::spawn(async move {
        let _permit = permit;
        let mut builder = http1::Builder::new();
        builder
            .timer(TokioTimer::new())
            .header_read_timeout(HEADER_TIMEOUT);
        let service = TowerToHyperService::new(router);
        let mut conn = Box::pin(builder.serve_connection(TokioIo::new(stream), service));
        if *shutdown.borrow_and_update() {
            conn.as_mut().graceful_shutdown();
            let _closed = conn.await;
            return;
        }
        tokio::select! {
            _closed = &mut conn => {}
            _ = shutdown.changed() => {
                conn.as_mut().graceful_shutdown();
                let _closed = conn.await;
            }
        }
    });
}
