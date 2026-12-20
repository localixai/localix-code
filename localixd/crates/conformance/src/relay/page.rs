//! A page as the cases drive one against the relay (docs/link.md, "A browser"): its
//! token (client `localix-web`), its plain requests with an `Origin`, a ticket, and a socket
//! opened with one and admitted by its key's proof.

use crate::Failure;
use crate::issuer::web_token;
use crate::relay::Relay;
use ed25519_dalek::{Signer, SigningKey};
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;
use tungstenite::client::IntoClientRequest;
use tungstenite::protocol::WebSocket;
use tungstenite::{HandshakeError, Message, client};

/// What a refused upgrade answered: its HTTP status.
pub type Status = u16;

/// One page: its relay, account, token and device key.
pub struct Page<'a> {
    relay: &'a Relay,
    token: String,
    key: SigningKey,
}

impl<'a> Page<'a> {
    /// A page of `account` with a token lasting `lasts_s` seconds, its key made from `seed`.
    #[must_use]
    pub fn new(relay: &'a Relay, account: &str, lasts_s: u64, seed: u8) -> Self {
        let token = web_token(
            relay.issuer(),
            &relay.url(),
            account,
            lasts_s,
            u64::from(seed),
        );
        Self {
            relay,
            token,
            key: SigningKey::from_bytes(&[seed; 32]),
        }
    }

    /// `method path` with the page's bearer, `origin` and `body`: the status and the whole
    /// answer.
    ///
    /// # Errors
    /// A [`Failure`] when the relay cannot be reached.
    pub fn http(
        &self,
        method: &str,
        path: &str,
        origin: Option<&str>,
        body: &str,
    ) -> Result<(u16, String), Failure> {
        let (host, under) = self.address()?;
        let mut socket = TcpStream::connect(&host).map_err(|error| Failure(error.to_string()))?;
        let origin = origin.map_or_else(String::new, |origin| format!("origin: {origin}\r\n"));
        let text = format!(
            "{method} {under}{path} HTTP/1.1\r\nhost: {host}\r\nauthorization: Bearer {}\r\n{origin}content-type: application/json\r\ncontent-length: {}\r\n\r\n{body}",
            self.token,
            body.len()
        );
        socket
            .write_all(text.as_bytes())
            .map_err(|error| Failure(error.to_string()))?;
        let mut answer = String::new();
        // The relay closes once it answered; what came is the answer.
        let _read = socket.read_to_string(&mut answer);
        let status = answer
            .get(9..12)
            .and_then(|code| code.parse().ok())
            .unwrap_or(0);
        Ok((status, answer))
    }

    /// A ticket for `purpose` (`{"purpose":…}`), asked from `origin`: its text and life, or the
    /// status that refused it.
    ///
    /// # Errors
    /// A [`Failure`] when the relay cannot be reached or answers no ticket.
    pub fn ticket(
        &self,
        purpose: &Value,
        origin: &str,
    ) -> Result<Result<(String, u64), Status>, Failure> {
        let (status, answer) =
            self.http("POST", "/v1/ticket", Some(origin), &purpose.to_string())?;
        if status != 200 {
            return Ok(Err(status));
        }
        let body = answer.split("\r\n\r\n").nth(1).unwrap_or_default();
        let body: Value = serde_json::from_str(body).map_err(|error| Failure(error.to_string()))?;
        let ticket = body["ticket"].as_str().map(str::to_owned);
        let lives = body["expires_in"].as_u64();
        ticket
            .zip(lives)
            .map(Ok)
            .ok_or_else(|| Failure(format!("no ticket in {answer}")))
    }

    /// Opens `path?ticket=…` from `origin`: the socket once upgraded, or the refusal's status.
    ///
    /// # Errors
    /// A [`Failure`] when the relay cannot be reached.
    pub fn open(
        &self,
        path: &str,
        ticket: &str,
        origin: &str,
    ) -> Result<Result<WebSocket<TcpStream>, Status>, Failure> {
        let (host, under) = self.address()?;
        let url = format!("ws://{host}{under}{path}?ticket={ticket}");
        let failed = |error: &dyn std::fmt::Display| Failure(error.to_string());
        let mut request = url.into_client_request().map_err(|error| failed(&error))?;
        let headers = request.headers_mut();
        let protocol = "localix-relay.v2".parse().map_err(|error| failed(&error))?;
        headers.insert("sec-websocket-protocol", protocol);
        headers.insert("origin", origin.parse().map_err(|error| failed(&error))?);
        let socket = TcpStream::connect(&host).map_err(|error| failed(&error))?;
        let _set = socket.set_read_timeout(Some(Duration::from_secs(10)));
        match client(request, socket) {
            Ok((ws, _)) => Ok(Ok(ws)),
            Err(HandshakeError::Failure(tungstenite::Error::Http(answer))) => {
                Ok(Err(answer.status().as_u16()))
            }
            Err(other) => Err(failed(&other)),
        }
    }

    /// Answers the relay's challenge with the page's key over its token.
    ///
    /// # Errors
    /// A [`Failure`] when no challenge came or the proof cannot be sent.
    pub fn prove(&self, ws: &mut WebSocket<TcpStream>) -> Result<(), Failure> {
        let asked: Option<Value> = read_text(ws).and_then(|text| serde_json::from_str(&text).ok());
        let challenge = asked
            .as_ref()
            .and_then(|asked| asked["challenge"].as_str())
            .and_then(|text| decode_url(text).ok())
            .ok_or_else(|| Failure(format!("no challenge: {asked:?}")))?;
        let origin = self.relay.url();
        let length = u16::try_from(origin.len()).map_err(|error| Failure(error.to_string()))?;
        let mut message = b"localix-relay/1 proof\0".to_vec();
        message.extend_from_slice(&length.to_be_bytes());
        message.extend_from_slice(origin.as_bytes());
        message.extend_from_slice(&challenge);
        message.extend_from_slice(&Sha256::digest(self.token.as_bytes()));
        let proof = json!({ "proof": {
            "key": encode_url(self.key.verifying_key().as_bytes()),
            "sig": encode_url(&self.key.sign(&message).to_bytes()),
        }});
        ws.send(Message::Text(proof.to_string().into()))
            .map_err(|error| Failure(error.to_string()))
    }

    /// The page's Ed25519 seed, the device key it proves itself with.
    #[must_use]
    pub fn seed(&self) -> [u8; 32] {
        self.key.to_bytes()
    }

    /// The page's public key, base64url.
    #[must_use]
    pub fn sign_pub(&self) -> String {
        encode_url(self.key.verifying_key().as_bytes())
    }

    fn address(&self) -> Result<(String, String), Failure> {
        let url = self.relay.url();
        let rest = url.strip_prefix("http://").unwrap_or(&url);
        let (host, under) = rest
            .split_once('/')
            .ok_or_else(|| Failure(format!("no path in {url}")))?;
        Ok((host.to_owned(), format!("/{under}")))
    }
}

/// The next text frame, or `None` once the socket closed or nothing came.
pub fn read_text(ws: &mut WebSocket<TcpStream>) -> Option<String> {
    loop {
        match ws.read().ok()? {
            Message::Text(text) => return Some(text.to_string()),
            Message::Close(_) => return None,
            Message::Binary(_) | Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => {}
        }
    }
}

/// The code the socket was closed with (1006 when it just went).
pub fn closed_with(ws: &mut WebSocket<TcpStream>) -> u16 {
    loop {
        match ws.read() {
            Ok(Message::Close(Some(frame))) => return frame.code.into(),
            Ok(Message::Close(None)) | Err(_) => return 1006,
            Ok(
                Message::Text(_)
                | Message::Binary(_)
                | Message::Ping(_)
                | Message::Pong(_)
                | Message::Frame(_),
            ) => {}
        }
    }
}
