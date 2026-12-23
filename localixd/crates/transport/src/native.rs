//! ACP over Chromium's native messaging, for `localixd` started by a browser for an extension of
//! its own: each message is a 32-bit length in this machine's byte order and that many bytes of
//! JSON (Chromium's own framing). A browser takes at most 1 MiB in one message from its host, and
//! an ACP line may be far longer, so a line goes as pieces, `{"text": …, "more": true}` until the
//! last, whose `more` is false; each piece's text is at most `piece` bytes of UTF-8, cut on a
//! character's edge, so its JSON stays under the browser's bound even if every byte were escaped.
//! The browser's pages send their lines the same way. A line past `most`, a message too long to
//! be a piece, or one that is no piece ends the connection (S6).

use std::io;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio_util::bytes::{Buf as _, BufMut as _, BytesMut};
use tokio_util::codec::{Decoder, Encoder, FramedRead, FramedWrite};

use crate::lines::Lines;

/// The most text one piece carries toward a browser: escaped six times over, its JSON still fits
/// the 1 MiB a browser takes in one message from its host.
pub const NATIVE_PIECE_BYTES: usize = 128 * 1024;

/// A message's length takes 4 bytes; a piece's JSON is at most its text escaped (6 bytes for one)
/// and the object around it.
const LENGTH_BYTES: usize = 4;
const ESCAPED: usize = 6;
const AROUND: usize = 32;
/// Maximum pieces allowed in a single reassembled line so empty `more: true` frames cannot spin forever (S6).
const MAX_PIECES: usize = 4_096;

/// One piece of a line, as it crosses.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Piece<'a> {
    text: std::borrow::Cow<'a, str>,
    more: bool,
}

/// The length-prefixed message holding `json`, as a host writes one to its browser.
#[must_use]
pub fn native_frame(json: &[u8]) -> Vec<u8> {
    let mut framed = Vec::with_capacity(LENGTH_BYTES + json.len());
    let length = u32::try_from(json.len()).unwrap_or(u32::MAX);
    framed.extend_from_slice(&length.to_ne_bytes());
    framed.extend_from_slice(json);
    framed
}

/// Lines over this process's stdin and stdout as a browser's native messaging host.
pub fn native(most: usize) -> Lines {
    native_over(
        tokio::io::stdin(),
        tokio::io::stdout(),
        most,
        NATIVE_PIECE_BYTES,
    )
}

/// Lines over `read` and `write`, each line at most `most` bytes, each piece at most `piece`
/// (never below 4, the longest character).
pub fn native_over<R, W>(read: R, write: W, most: usize, piece: usize) -> Lines
where
    R: AsyncRead + Send + 'static,
    W: AsyncWrite + Send + 'static,
{
    let codec = Pieces {
        most,
        piece: piece.max(4),
        joined: String::new(),
        count: 0,
    };
    let incoming = FramedRead::new(read, codec.clone());
    let outgoing = FramedWrite::new(write, codec);
    (Box::pin(outgoing), Box::pin(incoming))
}

/// Cuts lines into pieces and joins pieces into lines.
#[derive(Clone)]
struct Pieces {
    most: usize,
    piece: usize,
    joined: String,
    count: usize,
}

impl Pieces {
    fn longest_message(&self) -> usize {
        self.piece * ESCAPED + AROUND
    }
}

fn invalid(said: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, said.to_owned())
}

/// What a message that is no piece was, with the reason it could not be read.
fn no_piece(error: &serde_json::Error) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("a message that is no piece: {error}"),
    )
}

impl Decoder for Pieces {
    type Item = String;
    type Error = io::Error;

    fn decode(&mut self, bytes: &mut BytesMut) -> io::Result<Option<String>> {
        loop {
            let Some(head) = bytes.get(..LENGTH_BYTES) else {
                return Ok(None);
            };
            let mut length = [0u8; LENGTH_BYTES];
            length.copy_from_slice(head);
            let length = usize::try_from(u32::from_ne_bytes(length)).unwrap_or(usize::MAX);
            if length > self.longest_message() {
                return Err(invalid("a message longer than a piece can be"));
            }
            if bytes.len() < LENGTH_BYTES + length {
                bytes.reserve(LENGTH_BYTES + length - bytes.len());
                return Ok(None);
            }
            bytes.advance(LENGTH_BYTES);
            let body = bytes.split_to(length);
            let piece: Piece<'_> =
                serde_json::from_slice(&body).map_err(|error| no_piece(&error))?;
            self.count = self.count.saturating_add(1);
            if self.count > MAX_PIECES {
                return Err(invalid("a message split into too many pieces"));
            }
            if self.joined.len().saturating_add(piece.text.len()) > self.most {
                return Err(invalid("a message longer than the daemon takes"));
            }
            self.joined.push_str(&piece.text);
            if !piece.more {
                self.count = 0;
                return Ok(Some(std::mem::take(&mut self.joined)));
            }
        }
    }

    fn decode_eof(&mut self, bytes: &mut BytesMut) -> io::Result<Option<String>> {
        if let Some(line) = self.decode(bytes)? {
            return Ok(Some(line));
        }
        if !bytes.is_empty() || !self.joined.is_empty() || self.count > 0 {
            return Err(invalid("native messaging stream ended mid-message"));
        }
        Ok(None)
    }
}

impl Encoder<String> for Pieces {
    type Error = io::Error;

    fn encode(&mut self, line: String, out: &mut BytesMut) -> io::Result<()> {
        let mut rest = line.as_str();
        loop {
            let mut cut = rest.len().min(self.piece);
            while !rest.is_char_boundary(cut) {
                cut -= 1;
            }
            let (text, after) = rest.split_at(cut);
            let piece = Piece {
                text: text.into(),
                more: !after.is_empty(),
            };
            let json = serde_json::to_vec(&piece).map_err(io::Error::other)?;
            let length = u32::try_from(json.len()).map_err(io::Error::other)?;
            out.reserve(LENGTH_BYTES + json.len());
            out.put_slice(&length.to_ne_bytes());
            out.put_slice(&json);
            if after.is_empty() {
                return Ok(());
            }
            rest = after;
        }
    }
}
