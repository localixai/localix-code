//! One HTTP/1 connection served by the relay's router (`Relay::router`), with upgrades to
//! WebSockets, each request told the address it came from ([`Peer`]). The binary's listener and
//! the daemon's tests serve the relay through this one function, so both run the same server.

use crate::Peer;
use axum::{Extension, Router};
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::sync::OwnedSemaphorePermit;

/// How long a client may take to send its request's headers.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);

/// Serves `stream` from `peer` by `router` in a task of its own, until the connection ends.
pub fn connection(stream: TcpStream, router: Router, peer: Peer) {
    spawn_connection(stream, router, peer, None);
}

/// Serves `stream` from `peer` by `router` in a task of its own, holding `permit` until the TCP
/// connection finishes.
pub fn connection_with_permit(
    stream: TcpStream,
    router: Router,
    peer: Peer,
    permit: OwnedSemaphorePermit,
) {
    spawn_connection(stream, router, peer, Some(permit));
}

fn spawn_connection(
    stream: TcpStream,
    router: Router,
    peer: Peer,
    permit: Option<OwnedSemaphorePermit>,
) {
    let _nodelay = stream.set_nodelay(true);
    let router = router.layer(Extension(peer));
    tokio::spawn(async move {
        let _permit = permit;
        let mut builder = http1::Builder::new();
        builder
            .timer(TokioTimer::new())
            .header_read_timeout(HEADER_TIMEOUT);
        let service = TowerToHyperService::new(router);
        let _closed = builder
            .serve_connection(TokioIo::new(stream), service)
            .with_upgrades()
            .await;
    });
}
