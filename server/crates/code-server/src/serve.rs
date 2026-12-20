//! `code-server`'s listeners until SIGTERM or SIGINT, or until the one-process lock is lost
//! (`single.rs`):
//! - the public port, each request answered by the dispatch (`dispatch.rs`): the session
//!   service's routes under its path, the relay's and `/ready` (`ready.rs`) for the rest;
//! - both contexts' metrics on the loopback `metrics_bind` (`metrics.rs`).
//!
//! A stop drains: the relay tells its links and lets streams finish while new connections are
//! still taken and answered `503` (docs/RELAY.md, "Restarts"); then taking stops, every
//! connection is told to finish, and their tasks are waited for, each wait bounded.

use crate::conn::{self, CLOSING};
use crate::dispatch::Dispatch;
use crate::ready;
use crate::single::{Held, Lost};
use crate::tracked::ConnTracker;
use crate::{metrics, trail};
use axum::Router;
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::service::TowerToHyperService;
use relay_http::{Phase, Relay};
use session_http::App;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Semaphore, watch};
use tokio::time::timeout;

const ACCEPT_PAUSE: Duration = Duration::from_millis(50);
const METRICS_CONNECTIONS: usize = 64;

/// The bound listeners.
pub(crate) struct Listeners {
    pub(crate) public: TcpListener,
    pub(crate) metrics: TcpListener,
}

/// What the listeners serve.
pub(crate) struct Served {
    pub(crate) relay: Arc<Relay>,
    pub(crate) session: Arc<App>,
    pub(crate) auth_path: String,
    /// On Postgres, the one-process lock: its loss stops the server.
    pub(crate) held: Option<Held>,
}

/// Serves until SIGTERM or SIGINT, then drains (`drain` at most for the relay's streams); the
/// error when the server stopped because the one-process lock was lost.
pub(crate) async fn serve(
    listeners: Listeners,
    served: Served,
    drain: Duration,
) -> Result<(), Lost> {
    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    let (stop_accept_tx, stop_accept_rx) = watch::channel(false);
    let tracker = Arc::new(ConnTracker::default());
    let relay = Arc::clone(&served.relay);
    let metrics = metrics::router(Arc::clone(&served.relay), Arc::clone(&served.session));
    let most = served.relay.max_connections().saturating_mul(2).max(1024);
    let held = served.held;
    let dispatch = dispatch_of(&served.relay, &served.session, served.auth_path);
    let stop = async {
        let why = stopped(held).await;
        wind_down(&relay, &tracker, (&shutdown_tx, &stop_accept_tx), drain).await;
        why
    };
    let ((), why) = tokio::join!(
        accept(
            &listeners,
            (dispatch, metrics, most),
            (&tracker, stop_accept_rx, shutdown_rx)
        ),
        stop,
    );
    why
}

/// The routers of both contexts.
fn dispatch_of(relay: &Arc<Relay>, session: &Arc<App>, auth_path: String) -> Dispatch {
    // `/ready` beside the relay's routes, outside both `/relay` and `/auth`.
    let ready = ready::router(Arc::clone(relay), Arc::clone(session));
    let auth = session_http::router(session, &auth_path);
    Dispatch {
        auth_path: Arc::from(auth_path),
        auth: TowerToHyperService::new(auth),
        relay_routes: TowerToHyperService::new(relay.router().merge(ready)),
    }
}

async fn wind_down(
    relay: &Relay,
    tracker: &ConnTracker,
    (shutdown_tx, stop_accept_tx): (&watch::Sender<bool>, &watch::Sender<bool>),
    drain: Duration,
) {
    trail::draining();
    relay.enter(Phase::Draining);
    let drained = timeout(drain, relay.idle()).await.is_ok();
    relay.enter(Phase::Closing);
    let closed = drained || timeout(CLOSING, relay.idle()).await.is_ok();
    stop_accept_tx.send_replace(true);
    shutdown_tx.send_replace(true);
    let tasks_done = timeout(CLOSING, tracker.wait_idle()).await.is_ok();
    trail::stopped(drained, closed && tasks_done);
}

/// What the listeners gave next.
enum Got {
    Stop,
    Conn(TcpStream, std::net::SocketAddr),
    Metrics(TcpStream),
    Failed(std::io::Error),
}

/// The next connection on any listener, or the stop.
async fn next(listeners: &Listeners, stop_accept: &mut watch::Receiver<bool>) -> Got {
    let got = tokio::select! {
        _ = stop_accept.changed() => return Got::Stop,
        got = listeners.public.accept() => got.map(|(s, f)| Got::Conn(s, f)),
        got = listeners.metrics.accept() => got.map(|(s, _from)| Got::Metrics(s)),
    };
    got.unwrap_or_else(Got::Failed)
}

async fn accept(
    listeners: &Listeners,
    (dispatch, metrics, most): (Dispatch, Router, usize),
    (tracker, mut stop_accept, shutdown): (
        &Arc<ConnTracker>,
        watch::Receiver<bool>,
        watch::Receiver<bool>,
    ),
) {
    let limits = (
        Arc::new(Semaphore::new(most)),
        Arc::new(Semaphore::new(METRICS_CONNECTIONS)),
    );
    while !*stop_accept.borrow() {
        match next(listeners, &mut stop_accept).await {
            Got::Stop => return,
            Got::Conn(stream, from) => {
                if let Ok(permit) = Arc::clone(&limits.0).try_acquire_owned() {
                    let dispatch = dispatch.clone();
                    let service = service_fn(move |req: hyper::Request<Incoming>| {
                        dispatch.clone().call(req, from.ip())
                    });
                    conn::spawn(stream, service, (permit, tracker.enter()), shutdown.clone());
                }
            }
            Got::Metrics(stream) => {
                if let Ok(permit) = Arc::clone(&limits.1).try_acquire_owned() {
                    let service = TowerToHyperService::new(metrics.clone());
                    conn::spawn(stream, service, (permit, tracker.enter()), shutdown.clone());
                }
            }
            Got::Failed(error) => refused(&error).await,
        }
    }
}

async fn refused(error: &std::io::Error) {
    trail::accept_failed(error);
    let _waited = timeout(ACCEPT_PAUSE, std::future::pending::<()>()).await;
}

/// Waits for SIGTERM or SIGINT, or for the one-process lock's loss: the error then.
async fn stopped(held: Option<Held>) -> Result<(), Lost> {
    let lost = async {
        match held {
            Some(held) => held.lost().await,
            None => std::future::pending().await,
        }
    };
    tokio::select! {
        () = signalled() => Ok(()),
        lost = lost => {
            trail::lock_lost();
            Err(lost)
        }
    }
}

async fn signalled() {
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
