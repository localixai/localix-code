//! The plain HTTP of the fake relay (and of the fake issuer, `issuer/serve.rs`): a request's
//! head read off the socket, and the answers it gives before and at an upgrade.

use std::io::{Read, Write};
use std::net::TcpStream;

/// The most a request's head may take: a bearer token and a WebSocket's headers fit well within.
const MOST_HEAD_BYTES: usize = 64 * 1024;

/// A request's first line and headers (names lower-cased), and what of its body came with them.
#[derive(Debug)]
pub(crate) struct Head {
    pub(crate) method: String,
    pub(crate) path: String,
    headers: Vec<(String, String)>,
    pub(super) rest: Vec<u8>,
}

impl Head {
    /// Reads a head off `socket`, up to its blank line.
    pub(crate) fn read(socket: &mut TcpStream) -> Option<Self> {
        let mut bytes = Vec::with_capacity(1024);
        let mut chunk = [0_u8; 1024];
        let end = loop {
            if let Some(end) = bytes.windows(4).position(|four| four == b"\r\n\r\n") {
                break end;
            }
            if bytes.len() > MOST_HEAD_BYTES {
                return None;
            }
            let read = socket.read(&mut chunk).ok()?;
            if read == 0 {
                return None;
            }
            bytes.extend_from_slice(&chunk[..read]);
        };
        let text = String::from_utf8(bytes[..end].to_vec()).ok()?;
        let rest = bytes[end + 4..].to_vec();
        let mut lines = text.split("\r\n");
        let mut first = lines.next()?.split(' ');
        let method = first.next()?.to_owned();
        let path = first.next()?.to_owned();
        let headers = lines
            .filter_map(|line| line.split_once(':'))
            .map(|(name, value)| (name.trim().to_ascii_lowercase(), value.trim().to_owned()))
            .collect();
        Some(Self {
            method,
            path,
            headers,
            rest,
        })
    }

    /// A header's value, by its lower-case name.
    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, value)| value.as_str())
    }

    /// The body, `content-length` bytes of it.
    pub(crate) fn body(&self, socket: &mut TcpStream) -> Option<Vec<u8>> {
        let length: usize = self.header("content-length")?.parse().ok()?;
        let mut body = self.rest.clone();
        while body.len() < length {
            let mut chunk = vec![0_u8; length - body.len()];
            let read = socket.read(&mut chunk).ok()?;
            if read == 0 {
                return None;
            }
            body.extend_from_slice(&chunk[..read]);
        }
        body.truncate(length);
        Some(body)
    }
}

/// Answers a plain HTTP request and ends the connection.
pub(crate) fn answer(socket: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        201 => "Created",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        426 => "Upgrade Required",
        503 => "Service Unavailable",
        _ => "Refused",
    };
    let text = format!(
        "HTTP/1.1 {status} {reason}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    );
    // A daemon that left before its answer has nothing to hear.
    let _gone = socket
        .write_all(text.as_bytes())
        .and_then(|()| socket.flush());
}

/// Answers an upgrade with 101 for the client's `sec-websocket-key`, speaking `protocol`.
pub(super) fn switch(socket: &mut TcpStream, head: &Head, protocol: &str) -> bool {
    let Some(key) = head.header("sec-websocket-key") else {
        answer(socket, 400, "");
        return false;
    };
    let accept = tungstenite::handshake::derive_accept_key(key.as_bytes());
    let text = format!(
        "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: {accept}\r\nsec-websocket-protocol: {protocol}\r\n\r\n"
    );
    socket
        .write_all(text.as_bytes())
        .and_then(|()| socket.flush())
        .is_ok()
}
