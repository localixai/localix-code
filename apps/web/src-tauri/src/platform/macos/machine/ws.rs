//! The WebSocket localixd's shared `serve` speaks on its Unix socket (`daemon.sock`, the path
//! `/acp`), as the desktop app speaks it (ported from `apps/desktop/src/terminal/daemon/ws.rs`,
//! TERM-120): the upgrade, checked by its accept key, then one text frame a message. A client's
//! frames are masked and a server's are not (RFC 6455, 5.1); a ping is answered with a pong, a
//! message in pieces is put back together, and a message past 64 MiB ends the connection.
//! Blocking reads and writes: each connection's reader is a thread of its own.

use std::io::{BufRead as _, BufReader, Read, Write};
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use sha1::{Digest as _, Sha1};

/// The most the daemon sends in one message.
const MOST_IN: usize = 64 << 20;
/// The longest answer head read before giving up.
const MOST_HEAD: usize = 16 << 10;
/// Maximum wait for the local Unix-socket WebSocket upgrade handshake.
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
/// Maximum wait for a single write on the local Unix socket so a stalled peer cannot wedge writes.
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);
/// Normal WebSocket closure status code (RFC 6455 7.4.1).
const NORMAL_CLOSE: u16 = 1000;
/// RFC 6455's key suffix (1.3).
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const TEXT: u8 = 0x1;
const CLOSE: u8 = 0x8;
const PING: u8 = 0x9;
const PONG: u8 = 0xA;

/// Why connecting to the daemon's Unix socket failed: unreachable socket (no `serve` listening) vs
/// a listening daemon whose HTTP upgrade failed or refused the target.
pub(crate) enum ConnectError {
    Unreachable(std::io::Error),
    Upgrade(std::io::Error),
}

/// What the server sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Heard {
    Text(String),
    Ping(Vec<u8>),
    /// It closed the connection, or the bytes stopped.
    Closed {
        clean: bool,
        words: String,
    },
}

/// The read half of an upgraded connection.
pub(crate) struct Reader {
    from: BufReader<UnixStream>,
    /// The pieces so far of a message not whole yet: a ping may come between them.
    partial: Vec<u8>,
}

/// The write half: frames masked as a client's must be.
pub(crate) struct Writer {
    to: UnixStream,
}

/// Opens the socket at `path` and upgrades it to a WebSocket at `target` (`/acp`, or
/// `/acp?machine=<device>` for another machine of the account through this one).
pub(crate) fn connect(
    path: &Path,
    target: &str,
) -> Result<(Reader, Writer, UnixStream), ConnectError> {
    let mut to = UnixStream::connect(path).map_err(ConnectError::Unreachable)?;
    let _ = to.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
    let _ = to.set_write_timeout(Some(WRITE_TIMEOUT));
    let key = STANDARD.encode(random16());
    let ask = format!(
        "GET {target} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    to.write_all(ask.as_bytes())
        .map_err(ConnectError::Upgrade)?;
    let mut from = BufReader::new(to.try_clone().map_err(ConnectError::Upgrade)?);
    let head = head(&mut from).map_err(ConnectError::Upgrade)?;
    if let Some(problem) = refused(&head, &accept(&key)) {
        return Err(ConnectError::Upgrade(std::io::Error::other(format!(
            "localixd's socket: {problem}"
        ))));
    }
    // Clear read timeout after upgrade so idle connections stay open until the daemon closes them.
    let _ = from.get_ref().set_read_timeout(None);
    let raw = to.try_clone().map_err(ConnectError::Upgrade)?;
    Ok((Reader::over(from), Writer { to }, raw))
}

#[cfg(test)]
pub(crate) fn over_stream(stream: UnixStream) -> std::io::Result<(Reader, Writer, UnixStream)> {
    let from = BufReader::new(stream.try_clone()?);
    let raw = stream.try_clone()?;
    Ok((Reader::over(from), Writer { to: stream }, raw))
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
pub(crate) fn accept(key: &str) -> String {
    let mut sha = Sha1::new();
    sha.update(key.as_bytes());
    sha.update(GUID.as_bytes());
    STANDARD.encode(sha.finalize())
}

/// What is wrong with an upgrade's answer head, or none.
pub(crate) fn refused(head: &str, accept: &str) -> Option<String> {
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
pub(crate) fn frame(opcode: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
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

impl Writer {
    /// Sends `text` as one text frame.
    pub(crate) fn text(&mut self, text: &str) -> std::io::Result<()> {
        self.send(TEXT, text.as_bytes())
    }

    /// Answers a ping.
    pub(crate) fn pong(&mut self, payload: &[u8]) -> std::io::Result<()> {
        self.send(PONG, payload)
    }

    /// Says the connection ends, normally (1000), and shuts the socket.
    pub(crate) fn close(&mut self) {
        let _ = self.send(CLOSE, &[0x03, 0xe8]);
        let _ = self.to.shutdown(Shutdown::Both);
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
    pub(crate) fn next(&mut self) -> Heard {
        loop {
            let room = MOST_IN.saturating_sub(self.partial.len());
            let Ok((last, opcode, payload)) = self.one(room) else {
                return Heard::Closed {
                    clean: false,
                    words: "localixd closed the connection".to_owned(),
                };
            };
            match opcode {
                PING => return Heard::Ping(payload),
                PONG => {}
                CLOSE => return parse_close(&payload),
                _ => {
                    let whole = last && self.partial.is_empty();
                    if !whole {
                        self.partial.extend_from_slice(&payload);
                    }
                    if last {
                        let message = match whole {
                            true => payload,
                            false => std::mem::take(&mut self.partial),
                        };
                        return String::from_utf8(message).map_or_else(
                            |_| Heard::Closed {
                                clean: false,
                                words: "localixd sent invalid UTF-8".to_owned(),
                            },
                            Heard::Text,
                        );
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

/// Extracts close code and optional UTF-8 reason from a WebSocket CLOSE frame payload.
fn parse_close(payload: &[u8]) -> Heard {
    if payload.len() >= 2 {
        let code = u16::from_be_bytes([payload[0], payload[1]]);
        let reason = std::str::from_utf8(&payload[2..]).unwrap_or("").trim();
        let words = if reason.is_empty() {
            format!("localixd closed the connection ({code})")
        } else {
            reason.to_owned()
        };
        return Heard::Closed {
            clean: code == NORMAL_CLOSE,
            words,
        };
    }
    Heard::Closed {
        clean: true,
        words: "localixd closed the connection".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write as _;
    use std::os::unix::net::UnixStream;

    use super::{Heard, accept, frame, over_stream, refused};

    #[test]
    fn the_accept_key_is_rfc_6455s_example() {
        assert_eq!(
            accept("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }

    #[test]
    fn an_upgrade_is_refused_unless_it_switches_with_the_key() {
        let good =
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: k\r\n";
        assert_eq!(refused(good, "k"), None);
        assert!(refused(good, "other").is_some());
        assert!(refused("HTTP/1.1 403 Forbidden\r\n", "k").is_some());
    }

    #[test]
    fn a_frame_is_final_masked_and_sized() {
        let framed = frame(0x1, b"hi", [1, 2, 3, 4]);
        assert_eq!(framed[0], 0x81);
        assert_eq!(framed[1], 0x82);
        assert_eq!(&framed[6..], &[b'h' ^ 1, b'i' ^ 2]);
        assert_eq!(frame(0x1, &[0; 200], [0; 4])[1], 0x80 | 126);
    }

    #[test]
    fn a_message_is_heard_whole_in_one_frame_or_in_pieces_around_a_ping() -> std::io::Result<()> {
        let (client, mut daemon) = UnixStream::pair()?;
        let (mut reader, _writer, _raw) = over_stream(client)?;
        let piece = |last: bool, opcode: u8, text: &str| {
            let mut framed = frame(opcode, text.as_bytes(), [1, 2, 3, 4]);
            if !last {
                framed[0] &= 0x7f;
            }
            framed
        };
        for sent in [
            piece(true, 0x1, "whole"),
            piece(false, 0x1, "in "),
            piece(true, 0x9, "still there"),
            piece(false, 0x0, "three "),
            piece(true, 0x0, "pieces"),
            piece(true, 0x1, "the next"),
        ] {
            daemon.write_all(&sent)?;
        }
        drop(daemon);
        let text = |words: &str| Heard::Text(words.to_owned());
        assert_eq!(reader.next(), text("whole"));
        assert_eq!(reader.next(), Heard::Ping(b"still there".to_vec()));
        assert_eq!(reader.next(), text("in three pieces"));
        assert_eq!(
            reader.next(),
            text("the next"),
            "nothing of the last is left"
        );
        assert!(matches!(reader.next(), Heard::Closed { clean: false, .. }));
        Ok(())
    }
}
