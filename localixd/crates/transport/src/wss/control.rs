//! The link itself: the relay's text frames (a stream to open, a restart, a throttle, the
//! account's trust log grown, an enrolment's step), and every frame heard as a sign the link is
//! alive, until it ends: by the relay's close code, or told once in fixed words. The relay's pings
//! are answered by tungstenite as they are read. The daemon says short texts back on it (a renewed
//! token, an enrolment's step), one at a time between reads.

use futures::{SinkExt as _, StreamExt as _};
use tokio_tungstenite::tungstenite::error::ProtocolError;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::{Error, Message};

use super::Socket;

/// What the link heard next.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ControlEvent {
    /// A text frame from the relay.
    Text(String),
    /// A ping, a pong or a binary frame: nothing to act on, but the link is alive.
    Heard,
    /// The relay closed the link with this code (1005 when its close frame carried none).
    Closed(u16),
    /// The link ended with no close frame: `closed (1006)` for a connection that ended, `the
    /// socket failed` for an error.
    Ended(String),
}

/// The link's socket, read by one task.
#[derive(Debug)]
pub struct ControlSocket {
    socket: Socket,
    ended: Option<ControlEvent>,
}

impl ControlSocket {
    pub(super) const fn new(socket: Socket) -> Self {
        Self {
            socket,
            ended: None,
        }
    }

    /// The next thing the link heard; once it ended, that end again on every call. Cancel-safe:
    /// a frame half read stays in tungstenite's buffer for the next call.
    pub async fn next(&mut self) -> ControlEvent {
        if let Some(ended) = &self.ended {
            return ended.clone();
        }
        let event = match self.socket.next().await {
            Some(Ok(Message::Text(text))) => ControlEvent::Text(text.as_str().to_owned()),
            Some(Ok(
                Message::Ping(_) | Message::Pong(_) | Message::Binary(_) | Message::Frame(_),
            )) => ControlEvent::Heard,
            Some(Ok(Message::Close(frame))) => {
                let code = frame.map_or(CloseCode::Status, |frame| frame.code);
                ControlEvent::Closed(code.into())
            }
            Some(Err(error)) => ControlEvent::Ended(ended_by(&error).to_owned()),
            None => ControlEvent::Ended(ABNORMAL.to_owned()),
        };
        if matches!(event, ControlEvent::Closed(_) | ControlEvent::Ended(_)) {
            self.ended = Some(event.clone());
        }
        event
    }

    /// Sends one text frame to the relay. Not to be raced with [`ControlSocket::next`]: the one
    /// task that reads the link sends between its reads.
    ///
    /// # Errors
    /// The link ended, in the words [`ControlEvent::Ended`] would say it.
    pub async fn send(&mut self, text: String) -> Result<(), String> {
        if let Some(ControlEvent::Ended(said)) = &self.ended {
            return Err(said.clone());
        }
        self.socket
            .send(Message::Text(text.into()))
            .await
            .map_err(|error| ended_by(&error).to_owned())
    }

    /// Drops the connection at once: no close handshake, which would wait on an end that may be
    /// silent.
    pub fn terminate(self) {
        drop(self.socket);
    }
}

/// A connection that ended without a close frame, as a WebSocket says it.
const ABNORMAL: &str = "closed (1006)";

/// How a read error ends the link, in the words [`ControlEvent::Ended`] says it.
fn ended_by(error: &Error) -> &'static str {
    if without_close(error) {
        ABNORMAL
    } else {
        "the socket failed"
    }
}

/// Whether `error` is the connection ending without a close frame, which a WebSocket reports as
/// 1006; anything else is a failed socket.
pub(super) fn without_close(error: &Error) -> bool {
    matches!(
        error,
        Error::Protocol(ProtocolError::ResetWithoutClosingHandshake)
            | Error::ConnectionClosed
            | Error::AlreadyClosed
    ) || matches!(error, Error::Io(io) if io.kind() == std::io::ErrorKind::UnexpectedEof)
}
