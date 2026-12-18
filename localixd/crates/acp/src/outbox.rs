//! A connection's one bounded channel: the shell's frames for it, the responders the SDK hands
//! over, the requests settled, and the shell's word to close, in the order they were sent. Beside
//! it, the connection's credits (`credit`): how far it may run ahead of its transport, and the
//! shell's cut, which ends it at once with nothing more written.

use agent_client_protocol::{RawJsonRpcId, Responder};
use localixd_contracts::frame::{AskId, ReqId};
use tokio::sync::{mpsc, oneshot};

use crate::credit::Credits;
use crate::owed::Kind;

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
pub(crate) enum Msg<F> {
    /// A frame of the core's.
    Frame(F),
    /// The responder of a request the SDK just handed over, kept by the adapter's number (raw:
    /// the connection is version-neutral, its version the shell's), and what kind of request it answers.
    Keep(ReqId, Box<Responder<serde_json::Value>>, Kind),
    /// A request of the core's was answered.
    Settled(AskId),
    /// The core's number for the request the peer knows by this wire id, if one of the core's
    /// is still in flight under it (a harness's `elicitation/create` tied to a request, `ids`).
    Lookup(RawJsonRpcId, oneshot::Sender<Option<AskId>>),
    /// The adapter's number for the peer's own request it knows by this wire id, while the
    /// connection still owes its answer (the peer's `$/cancel_request`, `ids`).
    Owed(RawJsonRpcId, oneshot::Sender<Option<ReqId>>),
    /// The shell closes the connection.
    Close,
}

/// The sending half of a connection's channel, cloned freely; `F` is the frame type of its
/// direction ([`ToClient`](crate::ToClient) or [`ToHarness`](crate::ToHarness)).
pub struct Outbox<F>(pub(crate) mpsc::Sender<Msg<F>>, pub(crate) Credits);

impl<F> Clone for Outbox<F> {
    fn clone(&self) -> Self {
        Self(self.0.clone(), self.1.clone())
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
        self.0.send(Msg::Frame(frame)).await.map_err(|_closed| Gone)
    }

    /// Sends the connection a frame if its outbox has room, without waiting.
    ///
    /// # Errors
    /// [`Busy::Full`] with the frame when the outbox is full, [`Busy::Gone`] when the connection
    /// has ended.
    pub fn try_send(&self, frame: F) -> Result<(), Busy<F>> {
        self.0
            .try_send(Msg::Frame(frame))
            .map_err(|error| match error {
                mpsc::error::TrySendError::Full(Msg::Frame(frame)) => Busy::Full(frame),
                mpsc::error::TrySendError::Full(_) | mpsc::error::TrySendError::Closed(_) => {
                    Busy::Gone
                }
            })
    }

    /// Waits until the outbox has room for a frame.
    ///
    /// # Errors
    /// [`Gone`] when the connection has ended.
    pub async fn room(&self) -> Result<(), Gone> {
        self.0.reserve().await.map(drop).map_err(|_closed| Gone)
    }

    /// Reserves a guaranteed slot in the outbox so the caller can send without losing its slot to
    /// concurrent senders.
    ///
    /// # Errors
    /// [`Gone`] when the connection has ended.
    pub async fn reserve(&self) -> Result<Permit<'_, F>, Gone> {
        self.0.reserve().await.map(Permit).map_err(|_closed| Gone)
    }

    /// How many lines the connection's transport has taken: a full connection whose count moves
    /// is slow, one whose count stands still has stopped reading.
    #[must_use]
    pub fn written(&self) -> u64 {
        self.1.written()
    }

    /// Ends the connection now: what waits in its outbox and in the SDK is dropped, never
    /// written, and its transport closes. A client connection's task ends at once; one whose
    /// transport takes nothing more is the shell's to let go.
    pub fn cut(&self) {
        self.1.cut();
    }

    /// Waits until the connection is cut ([`Outbox::cut`]).
    pub async fn cut_off(&self) {
        self.1.cut_off().await;
    }

    /// Closes the connection once what was sent before is out.
    ///
    /// # Errors
    /// [`Gone`] when it has ended already.
    pub async fn close(&self) -> Result<(), Gone> {
        self.0.send(Msg::Close).await.map_err(|_closed| Gone)
    }

    pub(crate) async fn keep(&self, msg: Msg<F>) -> bool {
        self.0.send(msg).await.is_ok()
    }
}

/// A reserved slot in an [`Outbox`] that cannot be stolen before sending.
pub struct Permit<'a, F>(mpsc::Permit<'a, Msg<F>>);

impl<F> std::fmt::Debug for Permit<'_, F> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Permit")
    }
}

impl<F> Permit<'_, F> {
    /// Sends `frame` into the reserved outbox slot without waiting.
    pub fn send(self, frame: F) {
        self.0.send(Msg::Frame(frame));
    }
}

/// The receiving half, handed to [`serve_client`](crate::serve_client) or
/// [`drive_harness`](crate::drive_harness).
pub struct Inbox<F>(pub(crate) mpsc::Receiver<Msg<F>>, pub(crate) Credits);

impl<F> std::fmt::Debug for Inbox<F> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Inbox")
    }
}

/// A connection's channel, made before its task starts so the shell can send at once.
#[must_use]
pub fn outbox<F>() -> (Outbox<F>, Inbox<F>) {
    let (send, receive) = mpsc::channel(OUTBOX);
    let credits = Credits::new();
    (Outbox(send, credits.clone()), Inbox(receive, credits))
}
