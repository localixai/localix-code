//! The WebSocket localixd's shared `serve` speaks on its Unix socket (`daemon.sock`, the path
//! `/acp`): the upgrade, checked by its accept key, then one text frame a message. A client's
//! frames are masked and a server's are not (RFC 6455, 5.1); a ping is answered with a pong, a
//! message in pieces is put back together, and a message past 64 MiB, the most the daemon sends
//! in one, ends the connection. Blocking reads and writes: the client's reader and writer are
//! threads of their own.

use std::io::{BufRead as _, BufReader, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use sha1::{Digest as _, Sha1};

/// The most the daemon sends in one message.
const MOST_IN: usize = 64 << 20;
/// The longest answer head read before giving up.
const MOST_HEAD: usize = 16 << 10;
/// RFC 6455's key suffix (1.3).
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const TEXT: u8 = 0x1;
const CLOSE: u8 = 0x8;
const PING: u8 = 0x9;
const PONG: u8 = 0xA;

/// What the server sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Heard {
    Text(String),
    Ping(Vec<u8>),
    /// It closed the connection, or the bytes stopped.
    Closed,
}

/// The read half of an upgraded connection.
pub(super) struct Reader {
    from: BufReader<UnixStream>,
    /// A message's pieces so far: a ping may come between them.
    partial: Vec<u8>,
}

/// The write half: frames masked as a client's must be.
pub(super) struct Writer {
    to: UnixStream,
}

/// Opens the socket at `path` and upgrades it to a WebSocket at `/acp`.
pub(super) fn connect(path: &Path) -> std::io::Result<(Reader, Writer)> {
    let mut to = UnixStream::connect(path)?;
    let key = STANDARD.encode(random16());
    let ask = format!(
        "GET /acp HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    to.write_all(ask.as_bytes())?;
    let mut from = BufReader::new(to.try_clone()?);
    let head = head(&mut from)?;
    if let Some(problem) = refused(&head, &accept(&key)) {
        return Err(std::io::Error::other(format!(
            "localixd's socket: {problem}"
        )));
    }
    Ok((Reader::over(from), Writer { to }))
}

/// The answer's head, up to its blank line.
fn head(from: &mut BufReader<UnixStream>) -> std::io::Result<String> {
    let mut head = String::new();
    loop {
        let mut line = String::new();
        if from.read_line(&mut line)? == 0 {
            return Err(std::io::Error::other(
                "localixd's socket closed before the upgrade",
            ));
        }
        if line == "\r\n" {
            return Ok(head);
        }
        head.push_str(&line);
        if head.len() > MOST_HEAD {
            return Err(std::io::Error::other("an answer head over 16 KiB"));
        }
    }
}

/// The accept key the server must answer `key` with.
pub(super) fn accept(key: &str) -> String {
    let mut sha = Sha1::new();
    sha.update(key.as_bytes());
    sha.update(GUID.as_bytes());
    STANDARD.encode(sha.finalize())
}

/// What is wrong with an upgrade's answer head, or none.
pub(super) fn refused(head: &str, accept: &str) -> Option<String> {
    let mut lines = head.lines();
    let status = lines.next().unwrap_or("");
    if !status.starts_with("HTTP/1.1 101") {
        return Some(format!("the upgrade was answered {status}"));
    }
    let header = |name: &str| {
        (head.lines().skip(1))
            .filter_map(|line| line.split_once(':'))
            .find(|(key, _)| key.trim().eq_ignore_ascii_case(name))
            .map(|(_, value)| value.trim().to_owned())
    };
    if !header("upgrade").is_some_and(|value| value.eq_ignore_ascii_case("websocket")) {
        return Some("the answer upgrades to no WebSocket".into());
    }
    if header("sec-websocket-accept").as_deref() != Some(accept) {
        return Some("the answer accepts another key".into());
    }
    None
}

/// Sixteen bytes nobody can guess ahead: the upgrade's key, and each frame's mask.
fn random16() -> [u8; 16] {
    use std::hash::{BuildHasher as _, Hasher as _};
    let state = std::collections::hash_map::RandomState::new();
    let mut out = [0; 16];
    for (at, half) in out.chunks_mut(8).enumerate() {
        let mut hasher = state.build_hasher();
        hasher.write_usize(at);
        let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
        hasher.write_u128(since.map_or(0, |since| since.as_nanos()));
        half.copy_from_slice(&hasher.finish().to_le_bytes());
    }
    out
}

/// One frame as a client sends it: final, masked.
pub(super) fn frame(opcode: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 14);
    out.push(0x80 | opcode);
    match payload.len() {
        len @ 0..126 => out.push(0x80 | len.to_le_bytes()[0]),
        len @ 126..65536 => {
            out.push(0x80 | 126);
            out.extend_from_slice(&len.to_be_bytes()[6..]);
        }
        len => {
            out.push(0x80 | 127);
            out.extend_from_slice(&(len as u64).to_be_bytes());
        }
    }
    out.extend_from_slice(&mask);
    out.extend(payload.iter().zip(mask.iter().cycle()).map(|(b, m)| b ^ m));
    out
}

/// A reader of `from`, a server's end: the stand-in's (`stand_in.rs`).
#[cfg(any(test, feature = "test-server"))]
pub(super) fn reader(from: BufReader<UnixStream>) -> Reader {
    Reader::over(from)
}

impl Writer {
    /// Sends `text` as one text frame.
    pub(super) fn text(&mut self, text: &str) -> std::io::Result<()> {
        self.send(TEXT, text.as_bytes())
    }

    /// Answers a ping.
    pub(super) fn pong(&mut self, payload: &[u8]) -> std::io::Result<()> {
        self.send(PONG, payload)
    }

    /// Says the connection ends, normally (1000), and shuts the socket.
    pub(super) fn close(&mut self) {
        let _ = self.send(CLOSE, &[0x03, 0xe8]);
        let _ = self.to.shutdown(std::net::Shutdown::Both);
    }

    fn send(&mut self, opcode: u8, payload: &[u8]) -> std::io::Result<()> {
        let [a, b, c, d, ..] = random16();
        self.to.write_all(&frame(opcode, payload, [a, b, c, d]))
    }
}

impl Reader {
    fn over(from: BufReader<UnixStream>) -> Self {
        Self {
            from,
            partial: Vec::new(),
        }
    }

    /// The next message, a ping, or the end; a frame broken or too long ends it too.
    pub(super) fn next(&mut self) -> Heard {
        loop {
            let room = MOST_IN.saturating_sub(self.partial.len());
            let Ok((last, opcode, payload)) = self.one(room) else {
                return Heard::Closed;
            };
            match opcode {
                PING => return Heard::Ping(payload),
                PONG => {}
                CLOSE => return Heard::Closed,
                _ => {
                    self.partial.extend_from_slice(&payload);
                    if last {
                        let message = std::mem::take(&mut self.partial);
                        return String::from_utf8(message).map_or(Heard::Closed, Heard::Text);
                    }
                }
            }
        }
    }

    /// One frame: whether it is the last of its message, its opcode, its payload.
    fn one(&mut self, most: usize) -> std::io::Result<(bool, u8, Vec<u8>)> {
        let mut two = [0; 2];
        self.from.read_exact(&mut two)?;
        let (last, opcode) = (two[0] & 0x80 != 0, two[0] & 0x0f);
        let len = match two[1] & 0x7f {
            126 => {
                let mut bytes = [0; 2];
                self.from.read_exact(&mut bytes)?;
                u64::from(u16::from_be_bytes(bytes))
            }
            127 => {
                let mut bytes = [0; 8];
                self.from.read_exact(&mut bytes)?;
                u64::from_be_bytes(bytes)
            }
            len => u64::from(len),
        };
        let len = usize::try_from(len).map_err(std::io::Error::other)?;
        if len > most {
            return Err(std::io::Error::other("a message over 64 MiB"));
        }
        let mut mask = None;
        if two[1] & 0x80 != 0 {
            let mut bytes = [0; 4];
            self.from.read_exact(&mut bytes)?;
            mask = Some(bytes);
        }
        let mut payload = vec![0; len];
        self.from.read_exact(&mut payload)?;
        if let Some(mask) = mask {
            for (byte, m) in payload.iter_mut().zip(mask.iter().cycle()) {
                *byte ^= m;
            }
        }
        Ok((last, opcode, payload))
    }
}

#[cfg(test)]
#[path = "ws_tests.rs"]
mod tests;
