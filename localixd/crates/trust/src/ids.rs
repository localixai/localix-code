//! The names of a log's parts: a key's id (the first 16 bytes of its public key's SHA-256), the
//! log's own id (16 random bytes), and an entry's hash (the SHA-256 of its signed bytes). Each
//! is written as lower-case hex in JSON and on the command line.

use std::fmt;

use sha2::{Digest as _, Sha256};

/// Bytes of a key's id and of a log's id.
pub const ID_BYTES: usize = 16;

/// Bytes of an entry's hash.
pub const HASH_BYTES: usize = 32;

/// A signing key's id: a device's, or an enrolment key's.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct KeyId([u8; ID_BYTES]);

impl KeyId {
    /// The id of the Ed25519 public key `public`.
    #[must_use]
    pub fn of(public: &[u8; 32]) -> Self {
        let digest = Sha256::digest(public);
        let mut id = [0; ID_BYTES];
        id.copy_from_slice(digest.get(..ID_BYTES).unwrap_or(&[0; ID_BYTES]));
        Self(id)
    }

    /// An id from its bytes, as an entry holds it.
    #[must_use]
    pub const fn from_bytes(bytes: [u8; ID_BYTES]) -> Self {
        Self(bytes)
    }

    /// An id from its 32 hex characters.
    #[must_use]
    pub fn parse(hex: &str) -> Option<Self> {
        unhex(hex).map(Self)
    }

    /// The id's bytes.
    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; ID_BYTES] {
        &self.0
    }
}

/// A log's id, drawn once by the device that writes its genesis.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct LogId([u8; ID_BYTES]);

impl LogId {
    /// A log's id from its bytes.
    #[must_use]
    pub const fn from_bytes(bytes: [u8; ID_BYTES]) -> Self {
        Self(bytes)
    }

    /// A log's id from its 32 hex characters.
    #[must_use]
    pub fn parse(hex: &str) -> Option<Self> {
        unhex(hex).map(Self)
    }

    /// The id's bytes.
    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; ID_BYTES] {
        &self.0
    }
}

/// An entry's hash; the last one is the log's head.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Hash([u8; HASH_BYTES]);

impl Hash {
    /// The `prev` of a genesis: no entry before it.
    pub const ZERO: Self = Self([0; HASH_BYTES]);

    /// The SHA-256 of `bytes`.
    #[must_use]
    pub fn of(bytes: &[u8]) -> Self {
        Self(Sha256::digest(bytes).into())
    }

    /// A hash from its bytes.
    #[must_use]
    pub const fn from_bytes(bytes: [u8; HASH_BYTES]) -> Self {
        Self(bytes)
    }

    /// A hash from its 64 hex characters.
    #[must_use]
    pub fn parse(hex: &str) -> Option<Self> {
        unhex(hex).map(Self)
    }

    /// The hash's bytes.
    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; HASH_BYTES] {
        &self.0
    }
}

macro_rules! hex_text {
    ($($name:ident),*) => {$(
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&hex(&self.0))
            }
        }

        impl fmt::Debug for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "{}({})", stringify!($name), hex(&self.0))
            }
        }
    )*};
}

hex_text!(KeyId, LogId, Hash);

/// Bytes as lower-case hex.
#[must_use]
pub fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        for nibble in [byte >> 4, byte & 0x0f] {
            out.push(char::from(
                DIGITS.get(usize::from(nibble)).copied().unwrap_or(b'0'),
            ));
        }
    }
    out
}

/// `N` bytes from exactly `2N` lower-case hex characters.
#[must_use]
pub fn unhex<const N: usize>(text: &str) -> Option<[u8; N]> {
    let text = text.as_bytes();
    if text.len() != N * 2 {
        return None;
    }
    let mut out = [0; N];
    for (byte, [high, low]) in out.iter_mut().zip(text.as_chunks::<2>().0) {
        *byte = (nibble(*high)? << 4) | nibble(*low)?;
    }
    Some(out)
}

const fn nibble(char: u8) -> Option<u8> {
    match char {
        b'0'..=b'9' => Some(char - b'0'),
        b'a'..=b'f' => Some(char - b'a' + 10),
        _ => None,
    }
}
