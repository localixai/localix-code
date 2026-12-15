//! The relay's ids, each a newtype parsed at the edge (LS-TYPE-2): a device is named by its key,
//! a stream by an id the relay made, a connection by its number in this process.

use alloc::string::String;

/// The lowercase hexadecimal digits.
const HEX: &[u8; 16] = b"0123456789abcdef";

/// `bytes` as lowercase hexadecimal.
fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().saturating_mul(2));
    for b in bytes {
        for nibble in [b >> 4, b & 0x0f] {
            out.push(HEX.get(usize::from(nibble)).map_or('0', |c| char::from(*c)));
        }
    }
    out
}

/// The value of one lowercase hexadecimal digit; a `DeviceId` holds no other.
fn nibble(digit: u8) -> u8 {
    HEX.iter()
        .position(|d| *d == digit)
        .and_then(|n| u8::try_from(n).ok())
        .unwrap_or(0)
}

/// A device: 32 lowercase hex digits, the first 16 bytes of the SHA-256 of its Ed25519 public
/// key. The relay knows a device by the key it proved, never by a name it was told.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct DeviceId(String);

impl DeviceId {
    /// The device whose public key has the SHA-256 `key_digest`.
    #[must_use]
    pub fn of_key_digest(key_digest: &[u8; 32]) -> Self {
        Self(hex(key_digest.get(..16).unwrap_or_default()))
    }

    /// The device of the 16 bytes of its id, as the trust log writes it.
    #[must_use]
    pub fn of_id(id: &[u8; 16]) -> Self {
        Self(hex(id))
    }

    /// The 16 bytes of the id, as the trust log writes it.
    #[must_use]
    pub fn id_bytes(&self) -> [u8; 16] {
        let mut out = [0u8; 16];
        let digits = self.0.as_bytes();
        for (i, b) in out.iter_mut().enumerate() {
            let pair = digits.get(2 * i..2 * i + 2).unwrap_or_default();
            *b = pair.iter().fold(0, |acc, d| (acc << 4) | nibble(*d));
        }
        out
    }

    /// A device id as a client names it: exactly 32 lowercase hex digits.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let good = text.len() == 32 && text.bytes().all(|b| HEX.contains(&b));
        good.then(|| Self(String::from(text)))
    }

    /// The id as it travels.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The first 8 digits, for logs (docs/RELAY.md, "What the relay sees").
    #[must_use]
    pub fn short(&self) -> &str {
        self.0.get(..8).unwrap_or(&self.0)
    }
}

/// A stream the relay asked a machine to dial: 8 to 128 characters of `A-Z a-z 0-9 _ -`, since it
/// is a path segment, and never `spare`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StreamId(String);

impl StreamId {
    /// A fresh id from 16 random bytes: 32 hex digits.
    #[must_use]
    pub fn from_random(bytes: &[u8; 16]) -> Self {
        Self(hex(bytes))
    }

    /// An id as a machine dials it.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let allowed = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
        let good = (8..=128).contains(&text.len()) && text.bytes().all(allowed) && text != "spare";
        good.then(|| Self(String::from(text)))
    }

    /// The id as it travels.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The first 8 characters, for logs.
    #[must_use]
    pub fn short(&self) -> &str {
        self.0.get(..8).unwrap_or(&self.0)
    }
}

/// One WebSocket connection, numbered in the order this process accepted them: tells a link that
/// was replaced from the one that replaced it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ConnId(u64);

impl ConnId {
    /// Connection number `n`.
    #[must_use]
    pub const fn new(n: u64) -> Self {
        Self(n)
    }

    /// Its number.
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }
}

#[cfg(test)]
#[path = "ids_tests.rs"]
mod tests;
