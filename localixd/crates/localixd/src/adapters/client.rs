//! A client's connection task, and what the client's input ending means for it (ACP's stdio
//! transport, "Shutdown": the client closes the agent's input to end the connection, and the agent
//! exits once it has finished or stopped its work; D3: no request is dropped unanswered).
//! `localixd-acp` answers every request read before the end; once only turns wait: the connection
//! that ends the daemon (`acp --embedded`'s stdio, `ends_daemon = true`) signals `quiet` so the
//! daemon shuts down; any other connection (`quiet = None`) closes directly inside `serve_client`
//! without sending through `outbox` (avoiding self-deadlock on a full outbox, P2, D6).
//!
//! The shell may cut a connection (a revoked device, a client too slow to keep up, `wire`): the
//! connection then ends with nothing more written, its transport closing as it would on its own.
//! A transport that takes nothing more cannot even close, so after [`CLOSE_WITHIN`] the
//! connection is let go and its close said to the core here (S6, D6).

use std::time::Duration;

use localixd_acp::{Inbound, Outbox, ToClient};
use localixd_core::{ConnId, Input, Level, Log};
use localixd_transport::Lines as LinePair;
use tokio::sync::oneshot;
use tokio::task::JoinSet;

use super::toward::Toward;
use super::{Mailbox, ToCore};
use crate::log::Logger;
use crate::shell::{Arrived, Mail};

/// How long the daemon, once it has ended, waits for its clients to be written what was sent to
/// them before it exits: a client that stopped reading cannot hold it (S6).
pub(super) const FLUSH_WITHIN: Duration = Duration::from_secs(5);

/// How long a cut connection's transport has to close before the connection is let go: a peer
/// that reads nothing cannot hold it (S6).
pub(super) const CLOSE_WITHIN: Duration = Duration::from_secs(1);

/// One client connection to serve.
pub(super) struct Serving {
    pub(super) lines: LinePair,
    pub(super) deliver: ToCore<ConnId>,
    pub(super) outbox: Outbox<ToClient>,
    pub(super) inbox: localixd_acp::Inbox<ToClient>,
    /// Whether the daemon ends with it.
    pub(super) ends_daemon: bool,
    pub(super) log: Logger,
}

/// Serves `serving` until it ends; the daemon is told to shut down once, when the connection that
/// ends it has nothing left but turns, or has ended.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
pub(super) async fn serve(serving: Serving) {
    let Serving {
        lines,
        deliver,
        outbox: closer,
        inbox,
        ends_daemon,
        log,
    } = serving;
    let (mailbox, conn) = (deliver.mailbox.clone(), deliver.conn);
    let (quiet, quieted) = if ends_daemon {
        let (tx, rx) = oneshot::channel();
        (Some(tx), Some(rx))
    } else {
        (None, None)
    };
    let served = localixd_acp::serve_client(lines, deliver, inbox, quiet);
    tokio::pin!(served);
    let mut shut_down = false;
    let outcome = tokio::select! {
        outcome = &mut served => Some(outcome),
        () = closer.cut_off() => tokio::time::timeout(CLOSE_WITHIN, &mut served).await.ok(),
        () = wait_quiet(quieted) => {
            shut_down = true;
            shut_down_daemon(&mailbox).await;
            tokio::select! {
                outcome = &mut served => Some(outcome),
                () = closer.cut_off() => tokio::time::timeout(CLOSE_WITHIN, &mut served).await.ok(),
            }
        }
    };
    match outcome {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            log.write(&Log::new(Level::Warn, "client.connection_failed").with("error", error));
        }
        None => {
            // Let go: the core hears it closed, as the connection would have said (D6).
            let gone = Arrived::Client(conn, Inbound::Closed);
            drop(mailbox.send(Mail::Frame(gone)).await);
        }
    }
    if ends_daemon && !shut_down {
        shut_down_daemon(&mailbox).await;
    }
}

async fn wait_quiet(rx: Option<oneshot::Receiver<()>>) {
    match rx {
        Some(rx) => {
            if rx.await.is_err() {
                std::future::pending::<()>().await;
            }
        }
        None => std::future::pending().await,
    }
}

/// The daemon ends (the core stops every harness, then exits); a shell gone has ended already.
async fn shut_down_daemon(mailbox: &Mailbox) {
    drop(mailbox.send(Mail::Input(Input::Shutdown)).await);
}

/// Closes every client concurrently once what was sent to it is out, and waits for each to be
/// written, at most [`FLUSH_WITHIN`], so one stalled client cannot starve healthy ones (D3, S6).
pub(super) async fn flush<'a>(
    clients: impl Iterator<Item = &'a mut Toward<ToClient>>,
    connections: &mut JoinSet<()>,
) {
    let closing = futures::future::join_all(clients.map(Toward::close));
    let written = tokio::time::timeout(FLUSH_WITHIN, async {
        futures::future::join(closing, async {
            while connections.join_next().await.is_some() {}
        })
        .await;
    });
    if written.await.is_err() {
        connections.abort_all();
    }
}

/// Drains finished tasks from `set` without waiting, logging any task panic at `warn` (S6).
pub(super) fn reap(set: &mut JoinSet<()>, log: Logger) {
    while let Some(res) = set.try_join_next() {
        if let Err(error) = res
            && error.is_panic()
        {
            log.write(&Log::new(Level::Warn, "task.panicked").with("error", error));
        }
    }
}
