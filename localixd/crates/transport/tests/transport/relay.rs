//! A relay on 127.0.0.1 for the socket tests: it upgrades each connection (or refuses it with a
//! status), answers with a subprotocol or none, says its first frame (a challenge, a close, a
//! binary frame), and hands the test the socket and the upgrade's headers.

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::DialTo;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::{HeaderMap, HeaderValue, StatusCode};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;

/// The subprotocol every test dial asks.
pub(crate) const PROTOCOL: &str = "test-relay.v1";

/// The challenge a relay says unless told otherwise.
pub(crate) const CHALLENGE: &str = "challenge 7";

/// A connection the relay accepted: the upgrade's headers and the socket.
pub(crate) struct Accepted {
    pub(crate) headers: HeaderMap,
    pub(crate) socket: WebSocketStream<TcpStream>,
}

/// How the relay meets each connection.
#[derive(Clone, Copy)]
pub(crate) struct Relay {
    /// Refuse the upgrade with this status.
    pub(crate) refuse: Option<u16>,
    /// The subprotocol answered, or none.
    pub(crate) protocol: Option<&'static str>,
    /// The first frame said after the upgrade.
    pub(crate) first: First,
}

/// The relay's first frame.
#[derive(Clone, Copy)]
pub(crate) enum First {
    Text(&'static str),
    Close(u16),
    Binary,
}

impl Relay {
    /// A relay that upgrades, speaks the protocol and says its challenge.
    pub(crate) const FINE: Self = Self {
        refuse: None,
        protocol: Some(PROTOCOL),
        first: First::Text(CHALLENGE),
    };
}

/// The relay's address (`ws://127.0.0.1:<port>/link`) and the connections it accepts.
pub(crate) async fn serve(relay: Relay) -> (String, mpsc::Receiver<Accepted>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/link", listener.local_addr().unwrap());
    let (told, accepted) = mpsc::channel(4);
    tokio::spawn(async move {
        loop {
            let (tcp, _) = listener.accept().await.unwrap();
            let told = told.clone();
            tokio::spawn(async move {
                if let Some(accepted) = accept(tcp, relay).await {
                    let _ = told.send(accepted).await;
                }
            });
        }
    });
    (url, accepted)
}

async fn accept(tcp: TcpStream, relay: Relay) -> Option<Accepted> {
    let mut heard = HeaderMap::new();
    #[expect(
        clippy::result_large_err,
        reason = "tungstenite's accept callback returns its own ErrorResponse"
    )]
    let callback = |request: &Request, mut answer: Response| {
        heard = request.headers().clone();
        if let Some(status) = relay.refuse {
            let mut no = ErrorResponse::new(None);
            *no.status_mut() = StatusCode::from_u16(status).unwrap();
            return Err(no);
        }
        if let Some(protocol) = relay.protocol {
            let value = HeaderValue::from_static(protocol);
            answer.headers_mut().insert("sec-websocket-protocol", value);
        }
        Ok(answer)
    };
    let mut socket = tokio_tungstenite::accept_hdr_async(tcp, callback)
        .await
        .ok()?;
    let first = match relay.first {
        First::Text(text) => Message::text(text),
        First::Close(code) => Message::Close(Some(CloseFrame {
            code: code.into(),
            reason: "".into(),
        })),
        First::Binary => Message::Binary(vec![1].into()),
    };
    socket.send(first).await.ok()?;
    Some(Accepted {
        headers: heard,
        socket,
    })
}

/// The test's answer to a challenge: `proof <n>` for `challenge <n>`, nothing for anything else.
pub(crate) fn prove(text: &str) -> Option<Vec<String>> {
    let n = text.strip_prefix("challenge ")?;
    Some(vec![format!("proof {n}"), "hello".to_owned()])
}

/// A dial of `url` with the test's token, protocol and proof.
pub(crate) fn to(url: &str, most: usize) -> DialTo<'_> {
    DialTo {
        url,
        bearer: "the-relay-token",
        protocol: PROTOCOL,
        admit: &prove,
        most,
    }
}

/// The next text frame the relay reads, pings and pongs passed over.
pub(crate) async fn text(socket: &mut WebSocketStream<TcpStream>) -> String {
    loop {
        match socket.next().await.unwrap().unwrap() {
            Message::Text(text) => return text.as_str().to_owned(),
            other @ (Message::Binary(_) | Message::Close(_)) => panic!("{other:?}"),
            Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
        }
    }
}

/// The code the relay's socket was closed with.
pub(crate) async fn closed_with(socket: &mut WebSocketStream<TcpStream>) -> u16 {
    loop {
        match socket.next().await.unwrap().unwrap() {
            Message::Close(Some(CloseFrame { code, .. })) => return code.into(),
            Message::Close(None) => return 1005,
            Message::Text(_)
            | Message::Binary(_)
            | Message::Ping(_)
            | Message::Pong(_)
            | Message::Frame(_) => {}
        }
    }
}
