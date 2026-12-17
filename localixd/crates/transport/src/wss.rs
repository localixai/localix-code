//! Sockets out to the relay: a WebSocket over TLS (`wss://`), or plain `ws://` to this machine
//! only (a test's relay, a relay of one's own), with `Authorization: Bearer` and the relay's
//! subprotocol asked on the upgrade, then admitted: the relay's first text frame (its challenge)
//! is answered with the frames the caller makes of it (the device's proof, and the link's hello)
//! before the socket is handed on. Two kinds of socket come of a dial: the link itself
//! ([`ControlSocket`]: text frames, and every frame heard as liveness) and a stream
//! ([`StreamSocket`]: binary frames only, each bounded, at most 4 MiB held toward a slow peer).
//! The relay's protocol itself (what a challenge is, how a proof is made) is the caller's; this
//! adapter only carries it.
//!
//! No timer is armed here (E5): the dial's deadline and the link's silence are the pure link
//! machine's due moments, and the shell aborts a dial task or terminates a socket when one passes.
//!
//! TLS is rustls over ring with the system's own verifier ([`tls`]), the same rustls and
//! verifier the HTTPS adapter's ureq links, so the binary holds one TLS stack and one source of
//! trust.

mod control;
pub(crate) mod stream;
mod tls;

pub use control::{ControlEvent, ControlSocket};
pub use stream::{
    Gone, MOST_BUFFERED, StreamEnd, StreamFrames, StreamSender, StreamSocket, WORD_MOST,
};

use futures::{SinkExt as _, StreamExt as _};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;
use tokio_tungstenite::tungstenite::error::ProtocolError;
use tokio_tungstenite::tungstenite::http::{HeaderValue, Uri, header};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::{self, Error, Message};
use tokio_tungstenite::{Connector, MaybeTlsStream, WebSocketStream};

/// A dialled socket, before it is a link or a stream.
type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// What answers a relay's challenge: given its text frame, the text frames to send back in
/// order, or `None` when it is not a challenge.
pub type Admit<'a> = &'a (dyn Fn(&str) -> Option<Vec<String>> + Sync);

/// Where to dial and with what.
#[derive(Clone, Copy)]
pub struct DialTo<'a> {
    /// `wss://…`, or `ws://` to this machine.
    pub url: &'a str,
    /// The account's token for the relay, sent as `Authorization: Bearer <bearer>`.
    pub bearer: &'a str,
    /// The WebSocket subprotocol asked, which the relay must answer with.
    pub protocol: &'a str,
    /// The answer to the relay's challenge.
    pub admit: Admit<'a>,
    /// The most one incoming message may hold, in bytes (S6).
    pub most: usize,
}

impl std::fmt::Debug for DialTo<'_> {
    /// The address and the protocol; never the token.
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("DialTo")
            .field("url", &self.url)
            .field("protocol", &self.protocol)
            .field("most", &self.most)
            .finish_non_exhaustive()
    }
}

/// Why a dial did not give a socket.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DialError {
    /// The relay answered the upgrade with this HTTP status instead of 101.
    #[error("the relay answered {status}")]
    Refused {
        /// The status.
        status: u16,
    },
    /// The relay upgraded without the subprotocol asked: it speaks another one.
    #[error("the relay speaks another protocol")]
    Protocol,
    /// The relay closed the socket with this code before it was admitted.
    #[error("closed ({code})")]
    Closed {
        /// The close code.
        code: u16,
    },
    /// The address, the connection, TLS, the upgrade or the admission failed: what the system,
    /// TLS or the admission said.
    #[error("{0}")]
    Failed(String),
}

/// Dials the link itself.
///
/// # Errors
/// [`DialError::Refused`] with the status of a refused upgrade; [`DialError::Failed`] for an
/// address that may not be dialled (`ws://` to another machine), a failed connection or TLS.
pub async fn dial_control(to: DialTo<'_>) -> Result<ControlSocket, DialError> {
    Box::pin(dial(&to)).await.map(ControlSocket::new)
}

/// Dials a stream the relay asked for, the spare, or a machine of the account, and starts its one
/// task.
///
/// # Errors
/// As [`dial_control`].
pub async fn dial_stream(to: DialTo<'_>) -> Result<StreamSocket, DialError> {
    let socket = Box::pin(dial(&to)).await?;
    Ok(StreamSocket::new(socket, stream::Words::OneFirst))
}

fn failed(to: &DialTo<'_>, said: &dyn std::fmt::Display) -> DialError {
    DialError::Failed(format!("{}: {said}", to.url))
}

async fn dial(to: &DialTo<'_>) -> Result<Socket, DialError> {
    let failed = |said: &dyn std::fmt::Display| failed(to, said);
    let uri: Uri = to
        .url
        .parse()
        .map_err(|error: tungstenite::http::uri::InvalidUri| failed(&error))?;
    let host = uri.host().ok_or_else(|| failed(&"no host"))?;
    let (secure, port) = match uri.scheme_str() {
        Some("wss") => (true, uri.port_u16().unwrap_or(443)),
        Some("ws") if tls::loopback(host) => (false, uri.port_u16().unwrap_or(80)),
        Some(_) | None => return Err(failed(&"only wss://, or ws:// to this machine, is dialled")),
    };
    let mut request = to
        .url
        .into_client_request()
        .map_err(|error| failed(&error))?;
    let headers = request.headers_mut();
    let bearer = HeaderValue::try_from(format!("Bearer {}", to.bearer))
        .map_err(|_bad| failed(&"the credential is not a header's value"))?;
    headers.insert(header::AUTHORIZATION, bearer);
    let protocol = HeaderValue::try_from(to.protocol).map_err(|error| failed(&error))?;
    headers.insert(header::SEC_WEBSOCKET_PROTOCOL, protocol);
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let tcp = TcpStream::connect((bare, port))
        .await
        .map_err(|error| failed(&error))?;
    // Frames go out as they are sent: nothing waits in a buffer of ours for more to come.
    let _nodelay = tcp.set_nodelay(true);
    let connector = if secure {
        Connector::Rustls(tls::load_client_config().await.map_err(DialError::Failed)?)
    } else {
        Connector::Plain
    };
    let config = WebSocketConfig::default()
        .max_message_size(Some(to.most))
        .max_frame_size(Some(to.most));
    let (socket, _answer) = tokio_tungstenite::client_async_tls_with_config(
        request,
        tcp,
        Some(config),
        Some(connector),
    )
    .await
    .map_err(|error| {
        if let Error::Http(answer) = &error {
            DialError::Refused {
                status: answer.status().as_u16(),
            }
        } else if let Error::Protocol(ProtocolError::SecWebSocketSubProtocolError(_)) = &error {
            DialError::Protocol
        } else {
            failed(&error)
        }
    })?;
    Box::pin(admitted(socket, to)).await
}

/// The relay's challenge read (pings and pongs on the way answered and passed over), answered
/// with the caller's frames.
async fn admitted(mut socket: Socket, to: &DialTo<'_>) -> Result<Socket, DialError> {
    let challenge = loop {
        match socket.next().await {
            Some(Ok(Message::Text(text))) => break text,
            Some(Ok(Message::Close(frame))) => {
                let code = frame.map_or(CloseCode::Status, |frame| frame.code);
                return Err(DialError::Closed { code: code.into() });
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_))) => {}
            Some(Ok(Message::Binary(_))) => {
                return Err(failed(to, &"a binary frame before the challenge"));
            }
            Some(Err(error)) => return Err(failed(to, &error)),
            None => return Err(failed(to, &"ended before its challenge")),
        }
    };
    let frames = (to.admit)(challenge.as_str())
        .ok_or_else(|| failed(to, &"the relay's first frame is not a challenge"))?;
    for frame in frames {
        socket
            .send(Message::text(frame))
            .await
            .map_err(|error| failed(to, &error))?;
    }
    Ok(socket)
}
