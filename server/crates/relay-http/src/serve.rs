//! One HTTP/1 connection served by the relay's router (`Relay::router`), with upgrades to
//! WebSockets, each request told the address it came from ([`Peer`]): the relay alone, as this
//! crate's tests and the daemon's run it in their own process. The binary serves the relay's
//! routes beside the session service's, each connection counted and let finish at a stop
//! (`code-server/src/conn.rs`).

use crate::Peer;
use axum::{Extension, Router};
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use std::time::Duration;
use tokio::net::TcpStream;

/// How long a client may take to send its request's headers.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);

/// Serves `stream` from `peer` by `router` in a task of its own, until the connection ends.
pub fn connection(stream: TcpStream, router: Router, peer: Peer) {
    let _nodelay = stream.set_nodelay(true);
    let router = router.layer(Extension(peer));
    tokio::spawn(async move {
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
