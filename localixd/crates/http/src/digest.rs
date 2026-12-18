//! Pinned SHA-256 and SHA-512 digests checked as a build streams to disk.

use sha2::{Digest as _, Sha256, Sha512};

/// The digest a download must match, pinned before it starts: a build is never downloaded
/// without one. A build's SHA-256 (the ACP registry's), or an npm tarball's SHA-512 (its
/// integrity).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pinned(Digest);

#[derive(Debug, Clone, PartialEq, Eq)]
enum Digest {
    Sha256([u8; 32]),
    Sha512([u8; 64]),
}

impl Pinned {
    /// A SHA-256 written as 64 hexadecimal digits, in either case.
    #[must_use]
    pub fn from_hex(hex: &str) -> Option<Self> {
        decode(hex).map(|digest| Self(Digest::Sha256(digest)))
    }

    /// A SHA-512 written as 128 hexadecimal digits, in either case.
    #[must_use]
    pub fn sha512_from_hex(hex: &str) -> Option<Self> {
        decode(hex).map(|digest| Self(Digest::Sha512(digest)))
    }

    /// The digest in lowercase hexadecimal.
    #[must_use]
    pub fn hex(&self) -> String {
        match &self.0 {
            Digest::Sha256(digest) => hex(digest),
            Digest::Sha512(digest) => hex(digest),
        }
    }

    /// The algorithm's name, as an error says it.
    #[must_use]
    pub const fn algorithm(&self) -> &'static str {
        match self.0 {
            Digest::Sha256(_) => "SHA-256",
            Digest::Sha512(_) => "SHA-512",
        }
    }

    pub(crate) fn hasher(&self) -> Hasher {
        match self.0 {
            Digest::Sha256(_) => Hasher::Sha256(Sha256::new()),
            Digest::Sha512(_) => Hasher::Sha512(Sha512::new()),
        }
    }
}

/// `N` bytes written as `2N` hexadecimal digits, in either case.
fn decode<const N: usize>(hex: &str) -> Option<[u8; N]> {
    let bytes = hex.as_bytes();
    if bytes.len() != N.checked_mul(2)? {
        return None;
    }
    let mut digest = [0u8; N];
    for (slot, [high, low]) in digest.iter_mut().zip(bytes.as_chunks::<2>().0) {
        let high = char::from(*high).to_digit(16)?;
        let low = char::from(*low).to_digit(16)?;
        *slot = u8::try_from(high * 16 + low).ok()?;
    }
    Some(digest)
}

/// A download's digest as it streams, of the pinned kind.
pub(crate) enum Hasher {
    Sha256(Sha256),
    Sha512(Sha512),
}

impl Hasher {
    pub(crate) fn update(&mut self, chunk: &[u8]) {
        match self {
            Self::Sha256(hasher) => hasher.update(chunk),
            Self::Sha512(hasher) => hasher.update(chunk),
        }
    }

    pub(crate) fn hex(self) -> String {
        match self {
            Self::Sha256(hasher) => hex(&hasher.finalize()),
            Self::Sha512(hasher) => hex(&hasher.finalize()),
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len().saturating_mul(2));
    for &byte in bytes {
        out.push(char::from(DIGITS[usize::from(byte >> 4)]));
        out.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    out
}
