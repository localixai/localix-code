//! A client's end of one stream, held by a case: binary frames out, the daemon's frames in, and
//! how the stream closed. Through the relay it is a guest's stream the case asked for
//! ([`super::Relay::stream`]), which the front keeps and tampers with as any client's; with no
//! relay between it is a page's own stream to a daemon ([`StreamEnd::direct`]). Either way one task
//! on the relay's runtime carries its frames, and the case's thread waits on it.

use super::runtime::runtime;
use super::{Closed, Received};
use crate::Failure;
use futures::{SinkExt as _, StreamExt as _};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::runtime::Handle;
use tokio::sync::mpsc;
use tokio::time::timeout;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
use tokio_tungstenite::tungstenite::{Error, Message};

/// What a case sends down its stream.
enum Command {
    Binary(Vec<u8>),
    Close(u16, String),
}

/// How many frames may wait each way.
const QUEUE: usize = 1024;

/// One client stream.
pub struct StreamEnd {
    number: usize,
    commands: mpsc::Sender<Command>,
    from_daemon: mpsc::Receiver<Received>,
    handle: Handle,
    closed: Option<Closed>,
}

impl std::fmt::Debug for StreamEnd {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("StreamEnd")
            .field("stream", &self.number)
            .field("closed", &self.closed)
            .finish_non_exhaustive()
    }
}

/// Opens `ws://<address><path>` offering the relay's subprotocol, with `headers`: the socket, or
/// the status of an answer that was not an upgrade.
pub(super) async fn open(
    address: &str,
    path: &str,
    headers: &[(&'static str, String)],
) -> Result<Result<WebSocketStream<TcpStream>, u16>, Failure> {
    let failed = |error: &dyn std::fmt::Display| Failure(format!("{address}{path}: {error}"));
    let mut request = format!("ws://{address}{path}")
        .into_client_request()
        .map_err(|error| failed(&error))?;
    let have = request.headers_mut();
    let protocol = "localix-relay.v1".parse().map_err(|error| failed(&error))?;
    have.insert("sec-websocket-protocol", protocol);
    for (name, value) in headers {
        have.insert(*name, value.parse().map_err(|error| failed(&error))?);
    }
    let socket = TcpStream::connect(address)
        .await
        .map_err(|error| failed(&error))?;
    let config = WebSocketConfig::default().max_message_size(Some(64 << 20));
    match tokio_tungstenite::client_async_with_config(request, socket, Some(config)).await {
        Ok((ws, _)) => Ok(Ok(ws)),
        Err(Error::Http(answer)) => Ok(Err(answer.status().as_u16())),
        Err(other) => Err(failed(&other)),
    }
}

impl StreamEnd {
    /// The case's end of `ws`, stream `number`, carried by a task on `handle`.
    pub(super) fn bridge(ws: WebSocketStream<TcpStream>, number: usize, handle: Handle) -> Self {
        let (commands, taken) = mpsc::channel(QUEUE);
        let (heard, from_daemon) = mpsc::channel(QUEUE);
        handle.spawn(carry(ws, taken, heard));
        Self {
            number,
            commands,
            from_daemon,
            handle,
            closed: None,
        }
    }

    /// Opens `ws://<address>/v1/local` from `origin`, a daemon's own port or its network door
    /// (`docs/link.md`, "The same stream on this machine"): the stream, or the status of an answer
    /// that was not an upgrade.
    ///
    /// # Errors
    /// A [`Failure`] when the daemon cannot be reached.
    pub fn direct(address: &str, origin: &str) -> Result<Result<Self, u16>, Failure> {
        let handle = runtime()?;
        let headers = [("origin", origin.to_owned())];
        let opened = handle.block_on(open(address, "/v1/local", &headers))?;
        Ok(opened.map(|ws| Self::bridge(ws, 0, handle)))
    }

    /// The stream's number on its relay, from 1 ([`super::Seen::stream`]); 0 with no relay.
    #[must_use]
    pub const fn number(&self) -> usize {
        self.number
    }

    /// Sends one binary frame toward the daemon (the front tampers with it as with any).
    pub fn send(&mut self, frame: &[u8]) {
        // A stream already closed takes nothing; its close is what `next` gives.
        let _gone = self.commands.blocking_send(Command::Binary(frame.to_vec()));
    }

    /// The daemon's next frame, or how the stream closed (again on every later call).
    ///
    /// # Errors
    /// A [`Failure`] when neither came within `within`.
    pub fn next(&mut self, within: Duration) -> Result<Received, Failure> {
        if let Some(closed) = &self.closed {
            return Ok(Received::Closed(closed.clone()));
        }
        let heard = self
            .handle
            .block_on(async { timeout(within, self.from_daemon.recv()).await });
        let received = match heard {
            Ok(Some(received)) => received,
            Ok(None) => Received::Closed(Closed {
                code: 1006,
                reason: String::new(),
            }),
            Err(_) => {
                return Err(Failure(format!(
                    "stream {}: nothing from the daemon in {within:?}",
                    self.number
                )));
            }
        };
        if let Received::Closed(closed) = &received {
            self.closed = Some(closed.clone());
        }
        Ok(received)
    }

    /// The browser leaves: the stream closes 1000.
    pub fn close(&mut self) {
        if self.closed.is_none() {
            let reason = "the browser left";
            let _gone = self.commands.try_send(Command::Close(1000, reason.into()));
            self.closed = Some(Closed {
                code: 1000,
                reason: reason.into(),
            });
        }
    }
}

impl Drop for StreamEnd {
    fn drop(&mut self) {
        self.close();
    }
}

/// Carries the case's frames out and the daemon's in until the socket closes.
async fn carry(
    mut ws: WebSocketStream<TcpStream>,
    mut taken: mpsc::Receiver<Command>,
    heard: mpsc::Sender<Received>,
) {
    loop {
        tokio::select! {
            command = taken.recv() => match command {
                Some(Command::Binary(frame)) => {
                    if ws.send(Message::binary(frame)).await.is_err() {
                        break;
                    }
                }
                Some(Command::Close(code, reason)) => {
                    let frame = CloseFrame { code: code.into(), reason: reason.into() };
                    let _closing = ws.close(Some(frame)).await;
                }
                None => return,
            },
            read = ws.next() => match read {
                Some(Ok(Message::Binary(frame))) => {
                    if heard.send(Received::Frame(frame.to_vec())).await.is_err() {
                        return;
                    }
                }
                Some(Ok(Message::Close(frame))) => {
                    let closed = frame.map_or_else(
                        || Closed { code: 1005, reason: String::new() },
                        |frame| Closed { code: frame.code.into(), reason: frame.reason.as_str().to_owned() },
                    );
                    let _told = heard.send(Received::Closed(closed)).await;
                    return;
                }
                Some(Ok(_)) => {}
                Some(Err(_)) | None => break,
            },
        }
    }
    let gone = Closed {
        code: 1006,
        reason: String::new(),
    };
    let _told = heard.send(Received::Closed(gone)).await;
}
