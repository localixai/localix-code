//! A page as the cases drive one (docs/RELAY.md, "Pages"): its token (client `localix-web`), its
//! plain requests with an `Origin`, a ticket asked for a purpose, and a socket opened with the
//! ticket in its address and proven over the page's token.

use super::harness::{Client, Device, Lab, MIB, PATH, next_text};
use futures_util::SinkExt as _;
use relay_domain::ClientId;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;
use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{Error, Message};

/// A plain answer: its status, its head in lower case, and its body read as JSON.
pub(crate) struct Answer {
    pub(crate) status: u16,
    pub(crate) head: String,
    pub(crate) body: serde_json::Value,
}

impl Answer {
    /// The value of the header `name` (lower case), if the answer has it.
    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        self.head
            .lines()
            .find_map(|line| line.strip_prefix(&format!("{name}: ")))
    }
}

impl Lab {
    /// A page's access token for `sub`.
    pub(crate) fn page_token(&self, sub: &str) -> String {
        self.token_with(sub, |c| c.client_id = ClientId::new("localix-web"))
    }

    /// `method path` with `token` and `origin` when given, and `body`.
    pub(crate) async fn page_call(
        &self,
        (method, path): (&str, &str),
        token: Option<&str>,
        origin: Option<&str>,
        body: &str,
    ) -> Answer {
        let bearer = token.map_or_else(String::new, |t| format!("Authorization: Bearer {t}\r\n"));
        let from = origin.map_or_else(String::new, |o| format!("Origin: {o}\r\n"));
        let head = format!("{method} {PATH}{path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{bearer}{from}");
        let request = format!(
            "{head}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let mut stream = TcpStream::connect(("127.0.0.1", self.port)).await.unwrap();
        tokio::io::AsyncWriteExt::write_all(&mut stream, request.as_bytes())
            .await
            .unwrap();
        let mut answer = String::new();
        tokio::io::AsyncReadExt::read_to_string(&mut stream, &mut answer)
            .await
            .unwrap();
        let (head, body) = answer.split_once("\r\n\r\n").unwrap_or((&answer, ""));
        Answer {
            status: head.split(' ').nth(1).unwrap().parse().unwrap(),
            head: head.to_lowercase(),
            body: serde_json::from_str(body).unwrap_or(serde_json::Value::Null),
        }
    }

    /// A ticket asked with `token` from `origin` for `purpose` (a JSON body): its text.
    pub(crate) async fn ticket(&self, token: &str, origin: &str, purpose: &str) -> String {
        let answer = self
            .page_call(("POST", "/v1/ticket"), Some(token), Some(origin), purpose)
            .await;
        assert_eq!(answer.status, 200, "{}", answer.head);
        // Thirty seconds, or less for a bearer that ends sooner.
        let lives = answer.body["expires_in"].as_u64().unwrap();
        assert!((1..=30).contains(&lives), "{lives}");
        answer.body["ticket"].as_str().unwrap().to_owned()
    }

    /// Opens `path` (with its query) from `origin` with the subprotocol and no bearer.
    pub(crate) async fn dial_page(&self, path: &str, origin: &str) -> Result<Client, StatusCode> {
        let url = format!("ws://127.0.0.1:{}{PATH}{path}", self.port);
        let mut request = url.into_client_request().unwrap();
        let h = request.headers_mut();
        h.insert(
            "sec-websocket-protocol",
            HeaderValue::from_static("localix-relay.v1"),
        );
        h.insert("origin", HeaderValue::from_str(origin).unwrap());
        let stream = TcpStream::connect(("127.0.0.1", self.port)).await.unwrap();
        let config = WebSocketConfig::default()
            .max_message_size(Some(64 * MIB))
            .max_frame_size(Some(64 * MIB));
        match tokio_tungstenite::client_async_with_config(request, stream, Some(config)).await {
            Ok((ws, _)) => Ok(ws),
            Err(Error::Http(response)) => Err(response.status()),
            Err(other) => panic!("the dial failed: {other}"),
        }
    }

    /// A page's socket at `path`: a ticket for `purpose` with `token`, the dial from `origin`,
    /// and the challenge answered by `device` over the token.
    pub(crate) async fn page_socket(
        &self,
        (path, purpose): (&str, &str),
        token: &str,
        device: &Device,
        origin: &str,
    ) -> Client {
        let ticket = self.ticket(token, origin, purpose).await;
        let mut ws = self
            .dial_page(&format!("{path}?ticket={ticket}"), origin)
            .await
            .unwrap();
        let proof = device.prove(&self.origin, &next_text(&mut ws).await, token);
        ws.send(Message::text(proof)).await.unwrap();
        ws
    }
}

/// The body asking a ticket to reach `machine`.
pub(crate) fn connect_to(machine: &Device) -> String {
    format!(r#"{{"purpose":"connect","device":"{}"}}"#, machine.id())
}

/// The body asking a ticket to enrol.
pub(crate) const ENROLL: &str = r#"{"purpose":"enroll"}"#;
