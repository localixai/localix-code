//! One relay socket opened as a device opens it (docs/RELAY.md, "Admission"): a WebSocket upgrade
//! offering the subprotocol, with the bearer or a page's ticket, then the challenge read and the
//! proof sent. And the little a rig's socket does after: read the next text, skip the rest.

use crate::device::Device;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use std::net::SocketAddr;
use tokio::net::TcpStream;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::client::generate_key;
use tokio_tungstenite::tungstenite::http::Request;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;

/// The relay's subprotocol.
const SUBPROTOCOL: &str = "localix-relay.v2";

/// A rig's socket.
pub(crate) type Ws = WebSocketStream<TcpStream>;
/// Why a socket did not open or ended early.
pub(crate) type Failed = Box<dyn std::error::Error + Send + Sync>;

/// Where a socket goes and how it is admitted.
pub(crate) struct Dial<'a> {
    pub(crate) at: SocketAddr,
    /// The path under the server, `/relay/v1/link` and the like, with a ticket's query.
    pub(crate) path: &'a str,
    /// A device's bearer token; none for a page's ticket.
    pub(crate) bearer: Option<&'a str>,
    /// The page's origin, for a page's socket.
    pub(crate) origin: Option<&'a str>,
}

/// Opens the WebSocket of `dial`.
pub(crate) async fn open(dial: &Dial<'_>) -> Result<Ws, Failed> {
    let tcp = TcpStream::connect(dial.at).await?;
    tcp.set_nodelay(true)?;
    let mut request = Request::builder()
        .uri(format!("ws://{}{}", dial.at, dial.path))
        .header("Host", dial.at.to_string())
        .header("Connection", "Upgrade")
        .header("Upgrade", "websocket")
        .header("Sec-WebSocket-Version", "13")
        .header("Sec-WebSocket-Key", generate_key())
        .header("Sec-WebSocket-Protocol", SUBPROTOCOL);
    if let Some(bearer) = dial.bearer {
        request = request.header("Authorization", format!("Bearer {bearer}"));
    }
    if let Some(origin) = dial.origin {
        request = request.header("Origin", origin);
    }
    let config = WebSocketConfig::default().max_message_size(Some(64 << 20));
    let (ws, _answer) =
        tokio_tungstenite::client_async_with_config(request.body(())?, tcp, Some(config)).await?;
    Ok(ws)
}

/// Answers the relay's challenge on `ws` as `device`, binding the bearer whose SHA-256 is
/// `digest` to the relay's `address`.
pub(crate) async fn prove(
    ws: &mut Ws,
    device: &Device,
    address: &str,
    digest: &[u8; 32],
) -> Result<(), Failed> {
    let first = next_text(ws).await?;
    let challenge = first
        .get("challenge")
        .and_then(Value::as_str)
        .ok_or("no challenge")?;
    let challenge = URL_SAFE_NO_PAD
        .decode(challenge)
        .map_err(|e| format!("the challenge: {e}"))?;
    let sig = device.prove(address, &challenge, digest);
    let proof = json!({"proof": {
        "key": URL_SAFE_NO_PAD.encode(device.public()),
        "sig": URL_SAFE_NO_PAD.encode(sig),
    }});
    ws.send(Message::text(proof.to_string())).await?;
    Ok(())
}

/// The next text frame on `ws`, read as JSON; pings and pongs are passed over (the library
/// answers a ping as it reads).
pub(crate) async fn next_text(ws: &mut Ws) -> Result<Value, Failed> {
    while let Some(message) = ws.next().await {
        match message? {
            Message::Text(text) => return Ok(serde_json::from_str(text.as_str())?),
            Message::Close(frame) => return Err(format!("closed: {frame:?}").into()),
            Message::Binary(_) | Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
        }
    }
    Err("the socket ended".into())
}
