//! A stream the link opened: opaque binary frames, one
//! frame one message, each at most `most` bytes. A text frame closes it `1003 binary frames only`,
//! but for the relay's one word on a stream the link dialled: a text frame of at most
//! [`WORD_MOST`] bytes before any binary frame, kept apart ([`StreamFrames::word`]), never a frame
//! (`docs/link.md`, "Whose a stream is"). A frame over the bound is `1008 message too
//! large`; pings are answered and never surface.
//!
//! One task owns the socket, so reading and writing never wait on each other's half: frames in
//! go to [`StreamFrames`] through a channel of one (a reader that does not read stops the task
//! reading the socket, so the peer's TCP window closes: S6), frames out come from
//! [`StreamSender`], which waits while the socket holds more than [`MOST_BUFFERED`] toward a slow
//! peer (a semaphore of bytes released as each frame is written). The task ends with the socket, or once both halves are dropped.

use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use futures::{Sink, SinkExt as _, StreamExt as _, ready};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, mpsc, oneshot};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::{Error, Message};

use tokio::io::{AsyncRead, AsyncWrite};
use tokio_tungstenite::WebSocketStream;

use super::control::without_close;

/// The most a stream holds toward its peer before a send waits.
pub const MOST_BUFFERED: usize = 4 * 1024 * 1024;
/// Bound on sending a close frame or delivering the terminal end event (S6).
const CLOSE_WITHIN: Duration = Duration::from_secs(2);

/// Close code for a text frame: link streams carry binary frames only.
const TEXT_CLOSE: u16 = 1003;
/// Close code for a frame past the bound.
const POLICY_CLOSE: u16 = 1008;

/// The most a word of the relay's before a stream's first frame may be.
pub const WORD_MOST: usize = 256;

/// Whether a stream takes the relay's one word before its first frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Words {
    /// One the link dialled at the relay: one text frame may come before the first binary one.
    OneFirst,
    /// One a page opened on this machine's port: no text frame at all.
    None,
}

/// How a stream ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamEnd {
    /// The far end closed it: its close code (1005 for none) and reason; 1006 when the
    /// connection ended without a close frame.
    Peer {
        /// The close code.
        code: u16,
        /// The reason, as sent.
        reason: String,
    },
    /// This end closed it: the sender's close, or a frame refused (1003, 1008).
    Here {
        /// The close code.
        code: u16,
        /// The reason.
        reason: String,
    },
    /// The socket failed.
    Failed,
}

/// The socket is gone: nothing more can be sent on it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the stream is closed")]
pub struct Gone;

/// What the sender asks of the task.
enum Out {
    Frame(Vec<u8>, OwnedSemaphorePermit),
    Close(u16, String),
}

/// What the task hands the reader.
enum In {
    Frame(Vec<u8>),
    /// The relay's word before the first frame.
    Word(String),
    End(StreamEnd),
}

/// A stream dialled and its task started, not yet split.
#[derive(Debug)]
pub struct StreamSocket {
    sender: StreamSender,
    frames: StreamFrames,
}

impl StreamSocket {
    /// Starts the stream's task on an upgraded socket: one the link dialled, or one a page opened
    /// on the TCP port ([`crate::Request::upgrade_stream`]).
    pub(crate) fn new<T>(socket: WebSocketStream<T>, words: Words) -> Self
    where
        T: AsyncRead + AsyncWrite + Unpin + Send + 'static,
    {
        let (out, commands) = mpsc::channel(8);
        let (heard, incoming) = mpsc::channel(1);
        let (close_tx, close_rx) = oneshot::channel();
        tokio::spawn(run(socket, commands, close_rx, heard, words));
        Self {
            sender: StreamSender {
                out,
                close_now: Some(close_tx),
                room: Arc::new(Semaphore::new(MOST_BUFFERED)),
            },
            frames: StreamFrames {
                incoming,
                ended: None,
                word: None,
            },
        }
    }

    /// The writing half and the reading half, each for its own task.
    #[must_use]
    pub fn split(self) -> (StreamSender, StreamFrames) {
        (self.sender, self.frames)
    }
}

/// Sends a stream's frames.
#[derive(Debug)]
pub struct StreamSender {
    out: mpsc::Sender<Out>,
    close_now: Option<oneshot::Sender<(u16, String)>>,
    room: Arc<Semaphore>,
}

impl StreamSender {
    /// Sends one binary frame, first waiting while the socket holds more than
    /// [`MOST_BUFFERED`]; a frame larger than that waits for the socket to hold nothing.
    ///
    /// # Errors
    /// [`Gone`] once the stream ended.
    pub async fn send(&mut self, frame: Vec<u8>) -> Result<(), Gone> {
        let wanted = u32::try_from(frame.len().clamp(1, MOST_BUFFERED)).map_err(|_big| Gone)?;
        let permit = Arc::clone(&self.room)
            .acquire_many_owned(wanted)
            .await
            .map_err(|_closed| Gone)?;
        self.out
            .send(Out::Frame(frame, permit))
            .await
            .map_err(|_gone| Gone)
    }

    /// Closes the stream with `code` and `reason`, after the frames already sent. A stream
    /// already gone needs nothing.
    pub async fn close(&mut self, code: u16, reason: &str) {
        let _gone = self.out.send(Out::Close(code, reason.to_owned())).await;
    }

    /// Closes the stream immediately with `code` and `reason`, discarding any queued outbound
    /// frames (S1, S6).
    pub fn close_now(&mut self, code: u16, reason: &str) {
        if let Some(tx) = self.close_now.take() {
            let _gone = tx.send((code, reason.to_owned()));
        }
    }
}

/// Receives a stream's frames.
#[derive(Debug)]
pub struct StreamFrames {
    incoming: mpsc::Receiver<In>,
    ended: Option<StreamEnd>,
    word: Option<String>,
}

impl StreamFrames {
    /// The next binary frame, whole; `None` once the stream ended ([`StreamFrames::ended`]
    /// says how). Cancel-safe.
    pub async fn next(&mut self) -> Option<Vec<u8>> {
        if self.ended.is_some() {
            return None;
        }
        loop {
            match self.incoming.recv().await {
                Some(In::Frame(frame)) => return Some(frame),
                Some(In::Word(word)) => self.word = Some(word),
                Some(In::End(end)) => {
                    self.ended = Some(end);
                    return None;
                }
                None => {
                    self.ended = Some(StreamEnd::Failed);
                    return None;
                }
            }
        }
    }

    /// The relay's word before the stream's first frame, once it was read (it comes before the
    /// first frame [`StreamFrames::next`] answers); `None` when it said none.
    #[must_use]
    pub fn word(&self) -> Option<&str> {
        self.word.as_deref()
    }

    /// How the stream ended, once [`StreamFrames::next`] said it did.
    #[must_use]
    pub fn ended(&self) -> Option<StreamEnd> {
        self.ended.clone()
    }
}

/// One outbound frame progressing through `Sink::poll_ready` -> `start_send` -> `poll_flush`
/// without blocking `close_now` or inbound reads (S1, S6).
#[derive(Default)]
struct Outbound {
    pending: Option<(Vec<u8>, OwnedSemaphorePermit)>,
    flushing: Option<OwnedSemaphorePermit>,
}

impl Outbound {
    const fn idle(&self) -> bool {
        self.pending.is_none() && self.flushing.is_none()
    }
}

fn drive_out<S>(sink: &mut S, out: &mut Outbound, cx: &mut Context<'_>) -> Poll<Result<(), Error>>
where
    S: Sink<Message, Error = Error> + Unpin,
{
    if out.pending.is_some() {
        ready!(Pin::new(&mut *sink).poll_ready(cx))?;
        if let Some((frame, permit)) = out.pending.take() {
            Pin::new(&mut *sink).start_send(Message::Binary(frame.into()))?;
            out.flushing = Some(permit);
        }
    }
    if out.flushing.is_some() {
        ready!(Pin::new(&mut *sink).poll_flush(cx))?;
        out.flushing = None;
    }
    Poll::Ready(Ok(()))
}

/// The stream's one task: frames out as they are sent, frames in as the reader makes room. The
/// socket is read only while a place for the next frame is reserved, so a reader that does not
/// read stops the reading here, never the writing, and outbound writes never block `close_now` or
/// inbound reads.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn run<T>(
    socket: WebSocketStream<T>,
    commands: mpsc::Receiver<Out>,
    close_rx: oneshot::Receiver<(u16, String)>,
    heard: mpsc::Sender<In>,
    words: Words,
) where
    T: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let (mut sink, mut source) = socket.split();
    let mut may_word = words == Words::OneFirst;
    let mut commands = Some(commands);
    let mut close_now = Some(close_rx);
    let mut out = Outbound::default();
    let mut reading = true;
    let mut slot = None;
    let end = loop {
        if let Some(rx) = &mut close_now {
            match rx.try_recv() {
                Ok((code, reason)) => break close(&mut sink, code, reason).await,
                Err(oneshot::error::TryRecvError::Closed) => close_now = None,
                Err(oneshot::error::TryRecvError::Empty) => {}
            }
        }
        if commands.is_none() && out.idle() && !reading && close_now.is_none() {
            return;
        }
        tokio::select! {
            urgent = next_close(&mut close_now) => match urgent {
                Some((code, reason)) => break close(&mut sink, code, reason).await,
                None => close_now = None,
            },
            sent = futures::future::poll_fn(|cx| drive_out(&mut sink, &mut out, cx)), if !out.idle() => {
                if let Err(error) = sent {
                    break failure(&error);
                }
            }
            command = next_command(&mut commands), if out.idle() => match command {
                Some(Out::Frame(frame, permit)) => out.pending = Some((frame, permit)),
                Some(Out::Close(code, reason)) => break close(&mut sink, code, reason).await,
                None => commands = None,
            },
            reserved = heard.reserve(), if reading && slot.is_none() => match reserved {
                Ok(reserved) => slot = Some(reserved),
                Err(_closed) => reading = false,
            },
            // A place held for a reader that is gone is let go once nothing is left to send.
            () = heard.closed(), if slot.is_some() && commands.is_none() && out.idle() => {
                slot = None;
                reading = false;
            }
            message = source.next(), if slot.is_some() => match message {
                Some(Ok(Message::Binary(frame))) => {
                    may_word = false;
                    if let Some(slot) = slot.take() {
                        slot.send(In::Frame(frame.into()));
                    }
                }
                Some(Ok(Message::Text(word))) if may_word && word.len() <= WORD_MOST => {
                    may_word = false;
                    if let Some(slot) = slot.take() {
                        slot.send(In::Word(word.as_str().to_owned()));
                    }
                }
                Some(Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_))) => {}
                Some(Ok(Message::Text(_))) => {
                    break close(&mut sink, TEXT_CLOSE, "binary frames only".to_owned()).await;
                }
                Some(Ok(Message::Close(frame))) => {
                    break frame.map_or_else(
                        || peer(CloseCode::Status.into(), String::new()),
                        |frame| peer(frame.code.into(), frame.reason.as_str().to_owned()),
                    );
                }
                Some(Err(Error::Capacity(_))) => {
                    break close(&mut sink, POLICY_CLOSE, "message too large".to_owned()).await;
                }
                Some(Err(error)) => break failure(&error),
                None => break peer(CloseCode::Abnormal.into(), String::new()),
            },
        }
    };
    drop(commands);
    drop(out);
    match slot {
        Some(slot) => slot.send(In::End(end)),
        None => drop(tokio::time::timeout(CLOSE_WITHIN, heard.send(In::End(end))).await),
    }
}

/// Priority close signal; never wakes once the sender dropped without closing.
async fn next_close(close: &mut Option<oneshot::Receiver<(u16, String)>>) -> Option<(u16, String)> {
    match close {
        Some(rx) => rx.await.ok(),
        None => std::future::pending().await,
    }
}

/// The sender's next command; never, once the sender is gone.
async fn next_command(commands: &mut Option<mpsc::Receiver<Out>>) -> Option<Out> {
    match commands {
        Some(commands) => commands.recv().await,
        None => std::future::pending().await,
    }
}

/// The close frame sent, best effort and time-bounded: the stream ends here either way.
async fn close<S>(sink: &mut S, code: u16, reason: String) -> StreamEnd
where
    S: Sink<Message> + Unpin,
{
    let frame = CloseFrame {
        code: code.into(),
        reason: reason.as_str().into(),
    };
    let _sent = tokio::time::timeout(CLOSE_WITHIN, sink.send(Message::Close(Some(frame)))).await;
    StreamEnd::Here { code, reason }
}

const fn peer(code: u16, reason: String) -> StreamEnd {
    StreamEnd::Peer { code, reason }
}

fn failure(error: &Error) -> StreamEnd {
    if without_close(error) {
        peer(CloseCode::Abnormal.into(), String::new())
    } else {
        StreamEnd::Failed
    }
}
