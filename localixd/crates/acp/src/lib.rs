//! The JSON-RPC edge, layer 2 (AGENTS.md R3): one connection's lines on one side, the shell's
//! frames on the other. It serves a client's connection and drives a harness's, both raw, one
//! JSON message per line or WebSocket text frame, whatever carries it (`localixd-transport`).
//! Which ACP version a connection speaks is the shell's to negotiate and translate
//! (`crates/localixd/src/versions.rs`, D3), and what a message means is the core's: the frames
//! here are as the wire carried them, [`Inbound`] for the shell, [`ToClient`] and [`ToHarness`]
//! from the core, the envelope taken off and put on. The envelope stays here: the ids of each
//! end's requests, which of them are still owed an answer, and the cancelling of one.
//!
//! One connection is one task (`connection`) and an [`Outbox`]: everything the shell sends a
//! connection goes through that one bounded channel, in order.

mod connection;
pub mod envelope;
mod ids;
mod outbox;
mod owed;
mod writer;

pub use connection::BACKLOG;
pub use localixd_contracts::frame::{Inbound, ToClient, ToHarness};
pub use outbox::{Busy, Gone, Inbox, OUTBOX, Outbox, outbox};

use std::future::Future;
use std::io;

use connection::Peer;
use futures::{Sink, Stream};
use tokio::sync::oneshot;

/// Where a connection's frames go: the shell's mailbox, tagged with the connection's number.
pub trait Deliver: Send + Sync {
    /// Hands one frame over, waiting while the mailbox is full (S6); `false` when the shell is
    /// gone and the connection is to end.
    fn deliver(&self, frame: Inbound) -> impl Future<Output = bool> + Send;
}

/// Why a connection ended other than by closing.
#[derive(Debug, thiserror::Error)]
pub enum AcpError {
    /// Its transport broke, or the peer sent a line longer than the transport takes.
    #[error("the connection could not be read: {0}")]
    Read(#[source] io::Error),
    /// The peer took no more of what was written.
    #[error("the connection could not be written: {0}")]
    Write(#[source] io::Error),
}

/// Serves one client's connection over the transport's `lines` (its sink of lines and its stream)
/// until it closes, the shell closes it or the shell cuts it ([`Outbox::cut`]), then delivers
/// [`Inbound::Closed`]. `inbox` is the receiving half of the connection's [`outbox`].
///
/// When the client's input ends, every request it sent is answered first, but for turns, which
/// only an ACP v1 client waits on (D3, D6): once nothing else is owed, a connection given `quiet`
/// (the one the daemon ends with) tells it and stays until the shell closes it, and any other
/// ends.
///
/// # Errors
/// [`AcpError`] when the transport failed.
pub async fn serve_client<O, I, D>(
    lines: (O, I),
    deliver: D,
    inbox: Inbox<ToClient>,
    quiet: Option<oneshot::Sender<()>>,
) -> Result<(), AcpError>
where
    O: Sink<String, Error = io::Error> + Send + Unpin,
    I: Stream<Item = io::Result<String>> + Send,
    D: Deliver,
{
    let peer = Peer::Client {
        stays: quiet.is_some(),
        quiet,
    };
    connection::run(lines, &deliver, inbox, peer).await
}

/// Drives one harness's connection over `lines` until its output ends, the shell closes it, or
/// the shell cuts it ([`Outbox::cut`]), then delivers [`Inbound::Closed`]. A harness that closes
/// its input first is heard to its end, and what is asked of it meanwhile fails at once.
///
/// # Errors
/// [`AcpError`] when the transport failed.
pub async fn drive_harness<O, I, D>(
    lines: (O, I),
    deliver: D,
    inbox: Inbox<ToHarness>,
) -> Result<(), AcpError>
where
    O: Sink<String, Error = io::Error> + Send + Unpin,
    I: Stream<Item = io::Result<String>> + Send,
    D: Deliver,
{
    connection::run(lines, &deliver, inbox, Peer::Harness).await
}
