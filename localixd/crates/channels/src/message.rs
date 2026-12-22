//! The `messages` discipline (`docs/channels.md`, "Disciplines"): a channel's bytes as messages,
//! each `length (u32) || flags (u8) || body`, `length` counting the flags and the body. Bit 0 of
//! `flags` says the body is deflate-raw, chosen for bodies of 1 KiB or more when that is smaller;
//! any other bit is refused. A message is at most 32 MiB before compression, and a reader may take
//! less.

use miniz_oxide::deflate::compress_to_vec;
use miniz_oxide::inflate::{TINFLStatus, decompress_to_vec_with_limit};

/// The most a message's body holds, inflated.
pub const MESSAGE_MOST: usize = 32 << 20;
/// Bodies from this size are deflated when that is smaller.
const DEFLATE_FROM: usize = 1024;
/// The flag of a deflated body.
const DEFLATED: u8 = 1;
/// The level bodies are deflated at: zlib's default, the usual trade of time for size.
const LEVEL: u8 = 6;

/// Why a channel's messages cannot be read or written: the channel is reset `413` or `400`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Bad {
    /// A body past the reader's or the writer's bound, before or after inflating.
    #[error("a message past the most taken here")]
    TooLarge,
    /// A flag this version does not know.
    #[error("a message with an unknown flag")]
    Flags,
    /// A deflated body that does not inflate.
    #[error("a deflated message that does not inflate")]
    Inflate,
}

/// `body` as one message of a channel's bytes; deflated when `deflate` allows it and it is
/// smaller so.
///
/// # Errors
/// [`Bad::TooLarge`] for a body past [`MESSAGE_MOST`].
pub fn write(body: &[u8], deflate: bool) -> Result<Vec<u8>, Bad> {
    if body.len() > MESSAGE_MOST {
        return Err(Bad::TooLarge);
    }
    let packed = (deflate && body.len() >= DEFLATE_FROM)
        .then(|| compress_to_vec(body, LEVEL))
        .filter(|packed| packed.len() < body.len());
    let (flags, body) = match &packed {
        Some(packed) => (DEFLATED, packed.as_slice()),
        None => (0, body),
    };
    let length = u32::try_from(body.len() + 1).map_err(|_bad| Bad::TooLarge)?;
    let mut out = Vec::with_capacity(body.len() + 5);
    out.extend_from_slice(&length.to_be_bytes());
    out.push(flags);
    out.extend_from_slice(body);
    Ok(out)
}

/// The whole messages of a channel's bytes as they come, in order.
#[derive(Debug)]
pub struct Reader {
    held: Vec<u8>,
    most: usize,
}

impl Default for Reader {
    fn default() -> Self {
        Self::taking(MESSAGE_MOST)
    }
}

impl Reader {
    /// A reader of messages of at most `most` bytes, inflated.
    #[must_use]
    pub const fn taking(most: usize) -> Self {
        Self {
            held: Vec::new(),
            most,
        }
    }

    /// Takes `bytes` and gives the bodies of the messages they complete.
    ///
    /// # Errors
    /// [`Bad`] for a message past the bound, an unknown flag or a body that does not inflate:
    /// the reader is not used again.
    pub fn take(&mut self, bytes: &[u8]) -> Result<Vec<Vec<u8>>, Bad> {
        self.held.extend_from_slice(bytes);
        let (mut bodies, mut at) = (Vec::new(), 0);
        while let Some((body, used)) = next(self.held.get(at..).unwrap_or_default(), self.most)? {
            bodies.push(body);
            at += used;
        }
        self.held.drain(..at);
        Ok(bodies)
    }

    /// Bytes held of a message not whole yet.
    #[must_use]
    pub fn held(&self) -> usize {
        self.held.len()
    }
}

/// The first whole message of `bytes`, at most `most` inflated, and how many bytes it took; none
/// while it is not whole.
fn next(bytes: &[u8], most: usize) -> Result<Option<(Vec<u8>, usize)>, Bad> {
    let Some((length, rest)) = bytes.split_first_chunk::<4>() else {
        return Ok(None);
    };
    let length = usize::try_from(u32::from_be_bytes(*length)).map_err(|_bad| Bad::TooLarge)?;
    if length == 0 {
        return Err(Bad::Flags);
    }
    if length > most.saturating_add(1) {
        return Err(Bad::TooLarge);
    }
    let Some(message) = rest.get(..length) else {
        return Ok(None);
    };
    let (&flags, body) = message.split_first().ok_or(Bad::Flags)?;
    let body = match flags {
        0 => body.to_vec(),
        DEFLATED => decompress_to_vec_with_limit(body, most).map_err(|failed| {
            if failed.status == TINFLStatus::HasMoreOutput {
                Bad::TooLarge
            } else {
                Bad::Inflate
            }
        })?,
        _ => return Err(Bad::Flags),
    };
    Ok(Some((body, 4 + length)))
}
