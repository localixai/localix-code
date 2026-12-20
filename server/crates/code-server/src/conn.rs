//! One accepted connection, served as HTTP/1 with upgrades in a task of its own until it ends or
//! the server shuts down (then it is let finish for a bounded while). The task holds the
//! connection's permit and its place in the tracker for its whole life.

use crate::tracked::TrackedConn;
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper::service::HttpService;
use hyper_util::rt::{TokioIo, TokioTimer};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::sync::{OwnedSemaphorePermit, watch};
use tokio::time::timeout;

/// The longest a request's headers may take to arrive.
const HEADER_TIMEOUT: Duration = Duration::from_secs(15);
/// The longest a connection may take to finish once the server shuts down.
pub(crate) const CLOSING: Duration = Duration::from_secs(10);

/// Serves `stream` with `service` in a task of its own.
pub(crate) fn spawn<S>(
    stream: TcpStream,
    service: S,
    (permit, guard): (OwnedSemaphorePermit, TrackedConn),
    mut shutdown: watch::Receiver<bool>,
) where
    S: HttpService<Incoming> + Send + 'static,
    S::Future: Send,
    S::ResBody: Send,
    <S::ResBody as hyper::body::Body>::Data: Send,
    <S::ResBody as hyper::body::Body>::Error: Into<Box<dyn std::error::Error + Send + Sync>>,
    S::Error: Into<Box<dyn std::error::Error + Send + Sync>>,
{
    let _nodelay = stream.set_nodelay(true);
    tokio::spawn(async move {
        let (_permit, _guard) = (permit, guard);
        let mut builder = http1::Builder::new();
        builder
            .timer(TokioTimer::new())
            .header_read_timeout(HEADER_TIMEOUT);
        let conn = builder
            .serve_connection(TokioIo::new(stream), service)
            .with_upgrades();
        tokio::pin!(conn);
        tokio::select! {
            _ = &mut conn => {}
            _ = shutdown.changed() => {
                conn.as_mut().graceful_shutdown();
                let _done = timeout(CLOSING, &mut conn).await;
            }
        }
    });
}
