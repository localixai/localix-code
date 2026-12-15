//! How far a client's connection may run ahead of its transport (S6, P2). The SDK keeps what a
//! connection hands it in a queue of its own, unbounded, until the transport takes each line, so
//! a client that stops reading would hold everything it is sent. The connection takes a credit
//! for each message it hands the SDK, and the transport gives one back as it takes a line: at
//! most [`BACKLOG`] messages wait in the SDK. Past that the connection stops taking its outbox,
//! the outbox fills, and the shell's bounded wait decides what happens to the client.
//!
//! A cut ends the connection at once: the connection stops, and every line the SDK still holds
//! is dropped instead of written. A revoked device or a client too slow to keep up gets nothing
//! more, and its transport closes as it would on its own.

use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll};

use futures::Sink;
use tokio::sync::{Semaphore, watch};

/// How many messages a connection may hand the SDK before its transport has taken them.
pub const BACKLOG: usize = 32;

/// One connection's credits, shared by its task, its transport's sink and the shell's outbox.
#[derive(Debug, Clone)]
pub(crate) struct Credits {
    free: Arc<Semaphore>,
    cut: watch::Sender<bool>,
    /// How many lines the transport has taken: whether a full connection still moves.
    written: Arc<AtomicU64>,
}

impl Credits {
    pub(crate) fn new() -> Self {
        Self {
            free: Arc::new(Semaphore::new(BACKLOG)),
            cut: watch::Sender::new(false),
            written: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Takes a credit for one message, waiting while [`BACKLOG`] are in the SDK; `false` once the
    /// connection is cut.
    pub(crate) async fn take(&self) -> bool {
        match self.free.acquire().await {
            Ok(credit) => {
                credit.forget();
                true
            }
            Err(_closed) => false,
        }
    }

    /// Gives a credit back: a line went to the transport, or a message taken for made none. The
    /// SDK writes a few lines of its own; those give nothing past [`BACKLOG`].
    pub(crate) fn give(&self) {
        if self.free.available_permits() < BACKLOG {
            self.free.add_permits(1);
        }
    }

    /// How many lines the transport has taken so far.
    pub(crate) fn written(&self) -> u64 {
        self.written.load(Ordering::Relaxed)
    }

    /// Cuts the connection: no credit is taken from now on, and no line written.
    pub(crate) fn cut(&self) {
        self.free.close();
        self.cut.send_replace(true);
    }

    pub(crate) fn is_cut(&self) -> bool {
        *self.cut.borrow()
    }

    /// Waits until the connection is cut.
    pub(crate) async fn cut_off(&self) {
        let mut cut = self.cut.subscribe();
        // The sender lives in `self`, so the wait ends only with the cut.
        let _cut = cut.wait_for(|cut| *cut).await;
    }
}

/// A transport's sink of lines that gives a credit back for each line it takes, and drops every
/// line once the connection is cut.
pub(crate) struct Credited<O> {
    sink: O,
    credits: Credits,
}

impl<O> Credited<O> {
    pub(crate) const fn new(sink: O, credits: Credits) -> Self {
        Self { sink, credits }
    }
}

impl<O> Sink<String> for Credited<O>
where
    O: Sink<String, Error = std::io::Error> + Unpin,
{
    type Error = std::io::Error;

    fn poll_ready(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Result<(), Self::Error>> {
        // A cut connection's lines are dropped, so a transport that takes nothing cannot hold them.
        if self.credits.is_cut() {
            return Poll::Ready(Ok(()));
        }
        Pin::new(&mut self.sink).poll_ready(context)
    }

    fn start_send(mut self: Pin<&mut Self>, line: String) -> Result<(), Self::Error> {
        if self.credits.is_cut() {
            return Ok(());
        }
        self.credits.give();
        self.credits.written.fetch_add(1, Ordering::Relaxed);
        Pin::new(&mut self.sink).start_send(line)
    }

    fn poll_flush(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Result<(), Self::Error>> {
        if self.credits.is_cut() {
            return Poll::Ready(Ok(()));
        }
        Pin::new(&mut self.sink).poll_flush(context)
    }

    fn poll_close(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Result<(), Self::Error>> {
        Pin::new(&mut self.sink).poll_close(context)
    }
}
