//! A client of the running daemon, on either way in: the Unix socket (`local`) or the TCP port's
//! WebSocket with a device's token. It says `initialize` with the `ai.localix` advertisement, so
//! it is told `work/changed` and `access/changed`, and keeps what it was told while it waited for
//! an answer, so no notification is lost between two calls.

use std::collections::VecDeque;
use std::path::Path;

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{CLIENT_MESSAGE_BYTES, LineSink, LineStream, Socket};
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

use super::WITHIN;

enum Way {
    Lines(LineSink, LineStream),
    Web(Box<WebSocketStream<TcpStream>>),
}

/// One connection: what it sends, what comes, what it was told and not yet looked at.
pub(crate) struct Client {
    way: Way,
    id: u64,
    heard: VecDeque<Value>,
}

impl Client {
    /// `local`, on the daemon's socket.
    pub(crate) async fn local(socket: &Path) -> Self {
        let (to, from) = Socket::connect(socket, CLIENT_MESSAGE_BYTES).await.unwrap();
        Self::hello(Way::Lines(to, from)).await
    }

    /// The device of `token`, on the TCP port.
    pub(crate) async fn token(port: u16, token: &str) -> Self {
        let stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let mut request = format!("ws://127.0.0.1:{port}/acp")
            .into_client_request()
            .unwrap();
        let bearer = format!("Bearer {token}").parse().unwrap();
        request.headers_mut().insert("authorization", bearer);
        let (socket, _) = tokio_tungstenite::client_async(request, stream)
            .await
            .unwrap();
        Self::hello(Way::Web(Box::new(socket))).await
    }

    /// `local`, on the input and output of a daemon that serves on its own.
    pub(crate) async fn stdio((to, from): localixd_transport::Lines) -> Self {
        Self::hello(Way::Lines(to, from)).await
    }

    async fn hello(way: Way) -> Self {
        let mut client = Self {
            way,
            id: 0,
            heard: VecDeque::new(),
        };
        let hello = json!({ "protocolVersion": 2,
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
            "info": { "name": "work-sync-test", "version": "0" } });
        let answer = client.call("initialize", &hello).await;
        assert!(answer.get("result").is_some(), "{answer}");
        client
    }

    async fn send(&mut self, message: &Value) {
        let text = message.to_string();
        match &mut self.way {
            Way::Lines(to, _) => to.send(text).await.unwrap(),
            Way::Web(socket) => socket.send(Message::text(text)).await.unwrap(),
        }
    }

    /// The next message, or `None` once the connection is closed.
    pub(crate) async fn next(&mut self) -> Option<Value> {
        let next = async {
            match &mut self.way {
                Way::Lines(_, from) => from.next().await?.ok(),
                Way::Web(socket) => loop {
                    match socket.next().await?.ok()? {
                        Message::Text(text) => return Some(text.to_string()),
                        Message::Close(_) => return None,
                        Message::Binary(_)
                        | Message::Ping(_)
                        | Message::Pong(_)
                        | Message::Frame(_) => {}
                    }
                },
            }
        };
        let line = tokio::time::timeout(WITHIN, next)
            .await
            .expect("no message in time")?;
        Some(serde_json::from_str(&line).unwrap())
    }

    /// Sends a request and answers its id, its answer left to [`Client::answer`].
    pub(crate) async fn ask(&mut self, method: &str, params: &Value) -> u64 {
        self.id += 1;
        let request =
            json!({ "jsonrpc": "2.0", "id": self.id, "method": method, "params": params });
        self.send(&request).await;
        self.id
    }

    /// Sends a notification, which has no answer.
    pub(crate) async fn note(&mut self, method: &str, params: &Value) {
        let note = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        self.send(&note).await;
    }

    /// The whole answer to request `id` (`result` or `error`); notifications on the way are kept.
    pub(crate) async fn answer(&mut self, id: u64) -> Value {
        loop {
            let message = self.next().await.expect("the connection closed");
            if message["id"] == id && message.get("method").is_none() {
                return message;
            }
            if message.get("id").is_none() {
                self.heard.push_back(message);
            }
        }
    }

    /// Asks and waits for the whole answer.
    pub(crate) async fn call(&mut self, method: &str, params: &Value) -> Value {
        let id = self.ask(method, params).await;
        self.answer(id).await
    }

    /// Asks and gives the answer's `result`; an error fails the test.
    pub(crate) async fn result(&mut self, method: &str, params: &Value) -> Value {
        let answer = self.call(method, params).await;
        answer
            .get("result")
            .cloned()
            .unwrap_or_else(|| panic!("{method}: {answer}"))
    }

    /// The params of the next `method` told, earlier ones of other methods skipped.
    pub(crate) async fn told(&mut self, method: &str) -> Value {
        while let Some(message) = self.heard.pop_front() {
            if message["method"] == method {
                return message["params"].clone();
            }
        }
        loop {
            let message = self.next().await.expect("the connection closed");
            if message["method"] == method {
                return message["params"].clone();
            }
        }
    }
}
