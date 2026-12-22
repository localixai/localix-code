//! A connection's one bounded channel from the shell: the core's frames for it and the shell's
//! word to close, in the order they were sent. Beside it, its [`Gate`]: how many lines went out
//! to its transport, and the shell's cut, which ends it at once with nothing more written.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::sync::{mpsc, watch};

/// How many messages a connection's outbox holds before its sender waits (S6).
pub const OUTBOX: usize = 256;

/// The connection is gone: what was sent to it is dropped.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the connection is gone")]
pub struct Gone;

/// Why a frame was not taken at once.
#[derive(Debug)]
pub enum Busy<F> {
    /// The outbox is full: the frame, given back.
    Full(F),
    /// The connection is gone: the frame is dropped.
    Gone,
}

/// What reaches a connection's task.
#[derive(Debug)]
pub(crate) enum Msg<F> {
    /// A frame of the core's.
    Frame(F),
    /// The shell closes the connection.
    Close,
}

/// What the shell and a connection's task share beside the channel.
#[derive(Debug, Clone)]
pub(crate) struct Gate {
    cut: watch::Sender<bool>,
    /// How many lines the transport has taken: whether a full connection still moves.
    written: Arc<AtomicU64>,
}

impl Gate {
    pub(crate) fn new() -> Self {
        Self {
            cut: watch::Sender::new(false),
            written: Arc::new(AtomicU64::new(0)),
        }
    }

    /// The transport took a line.
    pub(crate) fn passed(&self) {
        self.written.fetch_add(1, Ordering::Relaxed);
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

/// The sending half of a connection's channel, cloned freely; `F` is the frame type of its
/// direction ([`ToClient`](crate::ToClient) or [`ToHarness`](crate::ToHarness)).
pub struct Outbox<F> {
    frames: mpsc::Sender<Msg<F>>,
    gate: Gate,
}

impl<F> Clone for Outbox<F> {
    fn clone(&self) -> Self {
        Self {
            frames: self.frames.clone(),
            gate: self.gate.clone(),
        }
    }
}

impl<F> std::fmt::Debug for Outbox<F> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Outbox")
    }
}

impl<F> Outbox<F> {
    /// Sends the connection a frame, waiting while its channel is full.
    ///
    /// # Errors
    /// [`Gone`] when the connection has ended.
    pub async fn send(&self, frame: F) -> Result<(), Gone> {
        self.frames
            .send(Msg::Frame(frame))
            .await
            .map_err(|_closed| Gone)
    }

    /// Sends the connection a frame if its outbox has room, without waiting.
    ///
    /// # Errors
    /// [`Busy::Full`] with the frame when the outbox is full, [`Busy::Gone`] when the connection
    /// has ended.
    pub fn try_send(&self, frame: F) -> Result<(), Busy<F>> {
        self.frames
            .try_send(Msg::Frame(frame))
            .map_err(|error| match error {
                mpsc::error::TrySendError::Full(Msg::Frame(frame)) => Busy::Full(frame),
                mpsc::error::TrySendError::Full(Msg::Close)
                | mpsc::error::TrySendError::Closed(_) => Busy::Gone,
            })
    }

    /// Waits until the outbox has room for a frame.
    ///
    /// # Errors
    /// [`Gone`] when the connection has ended.
    pub async fn room(&self) -> Result<(), Gone> {
        self.frames
            .reserve()
            .await
            .map(drop)
            .map_err(|_closed| Gone)
    }

    /// How many lines the connection's transport has taken: a full connection whose count moves
    /// is slow, one whose count stands still has stopped reading.
    #[must_use]
    pub fn written(&self) -> u64 {
        self.gate.written.load(Ordering::Relaxed)
    }

    /// Ends the connection now: what waits in its outbox and before its transport is dropped,
    /// never written, and its transport closes. The connection's task ends at once; one whose
    /// transport takes nothing more is the shell's to let go.
    pub fn cut(&self) {
        self.gate.cut.send_replace(true);
    }

    /// Waits until the connection is cut ([`Outbox::cut`]).
    pub async fn cut_off(&self) {
        self.gate.cut_off().await;
    }

    /// Closes the connection once what was sent before is out.
    ///
    /// # Errors
    /// [`Gone`] when it has ended already.
    pub async fn close(&self) -> Result<(), Gone> {
        self.frames.send(Msg::Close).await.map_err(|_closed| Gone)
    }
}

/// The receiving half, handed to [`serve_client`](crate::serve_client) or
/// [`drive_harness`](crate::drive_harness).
pub struct Inbox<F> {
    pub(crate) frames: mpsc::Receiver<Msg<F>>,
    pub(crate) gate: Gate,
}

impl<F> std::fmt::Debug for Inbox<F> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Inbox")
    }
}

/// A connection's channel, made before its task starts so the shell can send at once.
#[must_use]
pub fn outbox<F>() -> (Outbox<F>, Inbox<F>) {
    let (send, receive) = mpsc::channel(OUTBOX);
    let gate = Gate::new();
    let outbox = Outbox {
        frames: send,
        gate: gate.clone(),
    };
    let inbox = Inbox {
        frames: receive,
        gate,
    };
    (outbox, inbox)
}
