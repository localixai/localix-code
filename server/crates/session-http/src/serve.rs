//! One HTTP/1 connection served by a router, in a task of its own until it ends, with a deadline
//! for the request's headers.

use axum::Router;
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use std::time::Duration;
use tokio::net::TcpStream;

/// How long a client may take to send its request's headers.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);

/// Serves `stream` by `router` in a task of its own, until the connection ends.
pub fn connection(stream: TcpStream, router: Router) {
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
