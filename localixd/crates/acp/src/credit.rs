//! How far a connection may run ahead of its transport (S6, P2). The SDK keeps what a connection
//! hands it in a queue of its own, unbounded, until the transport takes each line, so a peer that
//! stops reading would hold everything it is sent. The connection acquires an RAII permit for each
//! message it hands the SDK and commits it only once queued; the transport gives one back as it
//! takes a line, bounded strictly by the committed in-flight count (`in_flight` atomic CAS) so at
//! most [`BACKLOG`] messages wait in the SDK and failed sends never leak or inflate permits.
//!
//! A cut ends the connection at once: the connection stops, and every line the SDK still holds is
//! dropped instead of written.

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::task::{Context, Poll};

use futures::Sink;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, watch};

/// How many messages a connection may hand the SDK before its transport has taken them.
pub const BACKLOG: usize = 32;

/// One connection's credits, shared by its task, its transport's sink and the shell's outbox.
#[derive(Debug, Clone)]
pub(crate) struct Credits {
    free: Arc<Semaphore>,
    /// Committed messages handed to the SDK and not yet taken by the transport.
    in_flight: Arc<AtomicUsize>,
    cut: watch::Sender<bool>,
    /// How many lines the transport has taken: whether a full connection still moves.
    written: Arc<AtomicU64>,
}

impl Credits {
    pub(crate) fn new() -> Self {
        Self {
            free: Arc::new(Semaphore::new(BACKLOG)),
            in_flight: Arc::new(AtomicUsize::new(0)),
            cut: watch::Sender::new(false),
            written: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Acquires an RAII credit for one message, waiting while [`BACKLOG`] are in the SDK; `None`
    /// once the connection is cut. Dropping the permit without calling [`Self::commit`] returns it
    /// immediately (e.g. if message construction fails before reaching the SDK).
    pub(crate) async fn take(&self) -> Option<OwnedSemaphorePermit> {
        Arc::clone(&self.free).acquire_owned().await.ok()
    }

    /// Commits a taken credit once the message has been queued in the SDK.
    pub(crate) fn commit(&self, permit: OwnedSemaphorePermit) {
        self.in_flight.fetch_add(1, Ordering::AcqRel);
        permit.forget();
    }

    /// Gives one committed credit back as a line reaches the transport. SDK-internal frames written
    /// when `in_flight == 0` never add phantom permits (race-free CAS).
    pub(crate) fn give(&self) {
        if self
            .in_flight
            .try_update(Ordering::AcqRel, Ordering::Acquire, |n| n.checked_sub(1))
            .is_ok()
        {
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
/// line once the connection is cut — waking any parked `poll_ready` or `poll_flush` immediately so
/// a stalled transport cannot hang [`Credits::cut`] (S6). On close, a healthy cut connection
/// (such as a revoked WebSocket) still delegates `poll_close` to the sink so its `4403` close
/// frame is sent, while a sink already stalled mid-write finishes immediately.
pub(crate) struct Credited<O> {
    sink: O,
    credits: Credits,
    cut_wait: Pin<Box<dyn Future<Output = ()> + Send>>,
    stalled: bool,
}

impl<O> Credited<O> {
    pub(crate) fn new(sink: O, credits: Credits) -> Self {
        let waiter = credits.clone();
        let cut_wait = Box::pin(async move { waiter.cut_off().await });
        Self {
            sink,
            credits,
            cut_wait,
            stalled: false,
        }
    }

    fn poll_cut(&mut self, context: &mut Context<'_>) -> bool {
        if self.credits.is_cut() {
            return true;
        }
        self.cut_wait.as_mut().poll(context).is_ready()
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
        if self.poll_cut(context) {
            return Poll::Ready(Ok(()));
        }
        let poll = Pin::new(&mut self.sink).poll_ready(context);
        self.stalled = poll.is_pending();
        poll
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
        if self.poll_cut(context) {
            return Poll::Ready(Ok(()));
        }
        let poll = Pin::new(&mut self.sink).poll_flush(context);
        self.stalled = poll.is_pending();
        poll
    }

    fn poll_close(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Result<(), Self::Error>> {
        if self.stalled && self.poll_cut(context) {
            return Poll::Ready(Ok(()));
        }
        Pin::new(&mut self.sink).poll_close(context)
    }
}
