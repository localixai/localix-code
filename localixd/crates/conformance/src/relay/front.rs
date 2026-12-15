//! The front: what every daemon, page and case dials in place of the relay, and what stands
//! between them and the real relay ([`super::inner`]), as the network and a relay's operator do.
//! Each connection's request is passed to the relay as it came; a WebSocket is then carried frame
//! by frame both ways ([`socket`]), a plain request answered by the relay ([`plain`]). Honest, it
//! changes nothing. A case makes it misbehave: tamper with a client's frames, go silent, half-close,
//! close or announce a restart, or tell a lying relay's lies about a log ([`lies`]); and it keeps
//! what passed for the case to look at ([`state`]).

mod lies;
mod plain;
mod pump;
mod said;
mod socket;
pub(crate) mod state;

pub(crate) use lies::{shown, tip_frame, truth};
pub(crate) use plain::tell_links;
pub(crate) use socket::CASE_HEADER;
pub(crate) use state::{Cmd, Front, Kind};

use super::PATH;
use localixd_contracts::wire::base64::decode_url;
use std::sync::Arc;
use tokio::io::AsyncReadExt as _;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

/// The most a request's or an answer's head may take.
const MOST_HEAD_BYTES: usize = 64 * 1024;

/// A request's or an answer's head as it came, with what followed it in the same reads.
pub(crate) struct Head {
    /// Its bytes, up to and with the blank line.
    pub(crate) raw: Vec<u8>,
    /// What came after the blank line.
    pub(crate) rest: Vec<u8>,
    /// The request's method, or the answer's protocol.
    pub(crate) first: String,
    /// The request's path, or the answer's status.
    pub(crate) second: String,
    /// The headers, names lower-cased.
    pub(crate) headers: Vec<(String, String)>,
}

impl Head {
    /// Reads a head off `stream`, up to its blank line.
    pub(crate) async fn read(stream: &mut TcpStream) -> Option<Self> {
        let mut bytes = Vec::with_capacity(1024);
        let mut chunk = vec![0_u8; 4096];
        let end = loop {
            if let Some(end) = bytes.windows(4).position(|four| four == b"\r\n\r\n") {
                break end + 4;
            }
            if bytes.len() > MOST_HEAD_BYTES {
                return None;
            }
            let read = stream.read(&mut chunk).await.ok()?;
            if read == 0 {
                return None;
            }
            bytes.extend_from_slice(&chunk[..read]);
        };
        let rest = bytes.split_off(end);
        let text = String::from_utf8(bytes.clone()).ok()?;
        let mut lines = text.split("\r\n");
        let mut first = lines.next()?.splitn(3, ' ');
        let (one, two) = (first.next()?.to_owned(), first.next()?.to_owned());
        let headers = lines
            .filter_map(|line| line.split_once(':'))
            .map(|(name, value)| (name.trim().to_ascii_lowercase(), value.trim().to_owned()))
            .collect();
        Some(Self {
            raw: bytes,
            rest,
            first: one,
            second: two,
            headers,
        })
    }

    /// The value of header `name` (lower case).
    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        let found = self.headers.iter().find(|(have, _)| have == name);
        found.map(|(_, value)| value.as_str())
    }

    /// Whether the request asks for a WebSocket.
    pub(crate) fn upgrade(&self) -> bool {
        self.header("upgrade")
            .is_some_and(|value| value.eq_ignore_ascii_case("websocket"))
    }

    /// The request's path under the relay's address, without its query: how a dial is named.
    pub(crate) fn under(&self) -> String {
        let path = self.second.split('?').next().unwrap_or_default();
        path.strip_prefix(PATH).unwrap_or(path).to_owned()
    }

    /// The request's bearer token.
    pub(crate) fn bearer(&self) -> Option<&str> {
        self.header("authorization")?.strip_prefix("Bearer ")
    }
}

/// The account a token names: its `sub`, read with no check (the relay checks it).
pub(crate) fn account_of(token: &str) -> Option<String> {
    let body = token.split('.').nth(1)?;
    let claims: serde_json::Value = serde_json::from_slice(&decode_url(body).ok()?).ok()?;
    claims["sub"].as_str().map(str::to_owned)
}

/// Takes connections on `listener` until `stop` says so.
pub(crate) async fn serve(
    front: Arc<Front>,
    listener: TcpListener,
    mut stop: watch::Receiver<bool>,
) {
    loop {
        tokio::select! {
            _ = stop.changed() => return,
            taken = listener.accept() => {
                if let Ok((stream, _peer)) = taken {
                    let _nagle = stream.set_nodelay(true);
                    tokio::spawn(connection(Arc::clone(&front), stream, stop.clone()));
                }
            }
        }
    }
}

/// One connection: its request passed on to the relay, as a WebSocket or a plain request.
async fn connection(front: Arc<Front>, mut down: TcpStream, stop: watch::Receiver<bool>) {
    let Some(head) = Head::read(&mut down).await else {
        return;
    };
    if head.upgrade() {
        socket::upgrade(front, down, head, stop).await;
    } else {
        plain::answer(&front, down, head).await;
    }
}
