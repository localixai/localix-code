//! One entry of an account's trust log, `localix-trust/1`; its bytes are the contract:
//!
//! ```text
//! U = "localix-trust/1" 0x00 || log_id 16 || seq u64be || prev 32 || kind u8 || signer 16 || b(body)
//! E = U || Ed25519(signer's key, U)
//! ```
//!
//! A device in a body (`D`) is `sign_pub 32 || noise_pub 32 || b(name) || b(platform) || pop 64`,
//! `pop` the new key's signature over `"localix-trust/1 pop" 0x00 || log_id || sign_pub ||
//! noise_pub || b(name) || b(platform)`. Reading is strict: exact lengths, a known kind, no byte
//! left over anywhere, at most 1 KiB; whatever reads back writes the same bytes.

use super::LogRefusal;
use super::bytes::{Reader, put_prefixed};
use super::text::{LogField, LogText};
use crate::{Crypto, DeviceId};
use alloc::vec::Vec;

/// The 16 bytes that open every entry.
pub const TRUST_DOMAIN: &[u8; 16] = b"localix-trust/1\0";
/// What opens the bytes a device's `pop` signs.
const POP_DOMAIN: &[u8] = b"localix-trust/1 pop\0";
/// The longest entry, in bytes.
pub const ENTRY_MOST: usize = 1024;

/// The id of an Ed25519 key in the log: the first 16 bytes of its SHA-256, the same bytes a
/// device id is the hexadecimal of.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct KeyId([u8; 16]);

impl KeyId {
    /// The id of these bytes.
    #[must_use]
    pub const fn new(bytes: [u8; 16]) -> Self {
        Self(bytes)
    }

    /// The id of the public key `key`.
    #[must_use]
    pub fn of_key(crypto: &dyn Crypto, key: &[u8; 32]) -> Self {
        Self(
            crypto
                .sha256(key)
                .first_chunk::<16>()
                .copied()
                .unwrap_or_default(),
        )
    }

    /// Its bytes.
    #[must_use]
    pub const fn bytes(&self) -> &[u8; 16] {
        &self.0
    }

    /// The device this id names, as the relay's other rules know it.
    #[must_use]
    pub fn device(&self) -> DeviceId {
        DeviceId::of_id(&self.0)
    }

    /// The id of `device`.
    #[must_use]
    pub fn of_device(device: &DeviceId) -> Self {
        Self(device.id_bytes())
    }
}

/// A device as an entry names it (`D`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceEntry {
    /// Its Ed25519 public key.
    pub sign_pub: [u8; 32],
    /// Its X25519 (Noise) public key.
    pub noise_pub: [u8; 32],
    /// Its name.
    pub name: LogText,
    /// Its platform.
    pub platform: LogText,
    /// The proof of its own key over the rest, in this log.
    pub pop: [u8; 64],
}

impl DeviceEntry {
    /// The bytes a device's `pop` signs in the log `log_id`.
    #[must_use]
    pub fn pop_message(
        log_id: &[u8; 16],
        (sign_pub, noise_pub): (&[u8; 32], &[u8; 32]),
        name: &LogText,
        platform: &LogText,
    ) -> Vec<u8> {
        let mut out = Vec::with_capacity(POP_DOMAIN.len() + 16 + 64 + 84);
        out.extend_from_slice(POP_DOMAIN);
        out.extend_from_slice(log_id);
        out.extend_from_slice(sign_pub);
        out.extend_from_slice(noise_pub);
        put_prefixed(&mut out, name.as_str().as_bytes());
        put_prefixed(&mut out, platform.as_str().as_bytes());
        out
    }

    /// What its `pop` must sign in the log `log_id`.
    #[must_use]
    pub fn signed_by_pop(&self, log_id: &[u8; 16]) -> Vec<u8> {
        let keys = (&self.sign_pub, &self.noise_pub);
        Self::pop_message(log_id, keys, &self.name, &self.platform)
    }

    fn write(&self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.sign_pub);
        out.extend_from_slice(&self.noise_pub);
        put_prefixed(out, self.name.as_str().as_bytes());
        put_prefixed(out, self.platform.as_str().as_bytes());
        out.extend_from_slice(&self.pop);
    }

    fn read(r: &mut Reader<'_>) -> Result<Self, LogRefusal> {
        Ok(Self {
            sign_pub: r.array().ok_or(LogRefusal::Malformed)?,
            noise_pub: r.array().ok_or(LogRefusal::Malformed)?,
            name: text(r, LogField::Name)?,
            platform: text(r, LogField::Platform)?,
            pop: r.array().ok_or(LogRefusal::Malformed)?,
        })
    }
}

/// An enrollment key as `enroll_key` adds it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EnrollKey {
    /// Its Ed25519 public key.
    pub key_pub: [u8; 32],
    /// When it stops being taken, in Unix seconds (judged by the relay, not by the log).
    pub expires_at: u64,
    /// What the person called it.
    pub label: LogText,
}

/// What an entry says.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    /// Kind 1: the log's first device, signed by itself.
    Genesis(DeviceEntry),
    /// Kind 2: a device added by a device of the log or an open enrollment key.
    AddDevice(DeviceEntry),
    /// Kind 3: a device or an open enrollment key taken out.
    Remove(KeyId),
    /// Kind 4: a device's new name.
    Rename(KeyId, LogText),
    /// Kind 5: an enrollment key, for a machine without a screen.
    EnrollKey(EnrollKey),
}

impl Body {
    /// Its kind byte.
    #[must_use]
    pub const fn kind(&self) -> u8 {
        match self {
            Self::Genesis(_) => 1,
            Self::AddDevice(_) => 2,
            Self::Remove(_) => 3,
            Self::Rename(..) => 4,
            Self::EnrollKey(_) => 5,
        }
    }

    fn write(&self, out: &mut Vec<u8>) {
        match self {
            Self::Genesis(d) | Self::AddDevice(d) => d.write(out),
            Self::Remove(id) => out.extend_from_slice(id.bytes()),
            Self::Rename(id, name) => {
                out.extend_from_slice(id.bytes());
                put_prefixed(out, name.as_str().as_bytes());
            }
            Self::EnrollKey(k) => {
                out.extend_from_slice(&k.key_pub);
                out.extend_from_slice(&k.expires_at.to_be_bytes());
                put_prefixed(out, k.label.as_str().as_bytes());
            }
        }
    }

    fn read(kind: u8, bytes: &[u8]) -> Result<Self, LogRefusal> {
        let mut r = Reader::new(bytes);
        let id = |r: &mut Reader<'_>| r.array().map(KeyId).ok_or(LogRefusal::Malformed);
        let body = match kind {
            1 => Self::Genesis(DeviceEntry::read(&mut r)?),
            2 => Self::AddDevice(DeviceEntry::read(&mut r)?),
            3 => Self::Remove(id(&mut r)?),
            4 => Self::Rename(id(&mut r)?, text(&mut r, LogField::Name)?),
            5 => Self::EnrollKey(EnrollKey {
                key_pub: r.array().ok_or(LogRefusal::Malformed)?,
                expires_at: r.u64().ok_or(LogRefusal::Malformed)?,
                label: text(&mut r, LogField::Label)?,
            }),
            _ => return Err(LogRefusal::UnknownKind),
        };
        if r.is_empty() {
            Ok(body)
        } else {
            Err(LogRefusal::TrailingBytes)
        }
    }
}

/// The next `b(text)` as `field`.
fn text(r: &mut Reader<'_>, field: LogField) -> Result<LogText, LogRefusal> {
    let bytes = r.prefixed().ok_or(LogRefusal::Malformed)?;
    let text = core::str::from_utf8(bytes).map_err(|_not_utf8| LogRefusal::BadText)?;
    LogText::new(field, text).ok_or(LogRefusal::BadText)
}

/// An entry before its signature: what `U` is made of.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Unsigned {
    /// The log's id.
    pub log_id: [u8; 16],
    /// Its place: 1 for the genesis, then one more each.
    pub seq: u64,
    /// The hash of the entry before it; zeros for the genesis.
    pub prev: [u8; 32],
    /// The id of the key that signs it.
    pub signer: KeyId,
    /// What it says.
    pub body: Body,
}

impl Unsigned {
    /// `U`: the bytes the signer signs.
    #[must_use]
    pub fn bytes(&self) -> Vec<u8> {
        let mut body = Vec::new();
        self.body.write(&mut body);
        let mut out = Vec::with_capacity(16 + 16 + 8 + 32 + 1 + 16 + 2 + body.len() + 64);
        out.extend_from_slice(TRUST_DOMAIN);
        out.extend_from_slice(&self.log_id);
        out.extend_from_slice(&self.seq.to_be_bytes());
        out.extend_from_slice(&self.prev);
        out.push(self.body.kind());
        out.extend_from_slice(self.signer.bytes());
        put_prefixed(&mut out, &body);
        out
    }

    /// The entry of this and its `signature` over `bytes()`.
    #[must_use]
    pub fn signed(self, signature: [u8; 64]) -> Entry {
        let mut bytes = self.bytes();
        bytes.extend_from_slice(&signature);
        Entry {
            unsigned: self,
            signature,
            bytes,
        }
    }
}

/// An entry of the log, as read or as written: its parts and its exact bytes `E`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    unsigned: Unsigned,
    signature: [u8; 64],
    bytes: Vec<u8>,
}

impl Entry {
    /// `bytes` read as an entry, strictly.
    ///
    /// # Errors
    /// `TooLong`, `Malformed`, `TrailingBytes`, `UnknownKind` or `BadText`.
    pub fn parse(bytes: &[u8]) -> Result<Self, LogRefusal> {
        if bytes.len() > ENTRY_MOST {
            return Err(LogRefusal::TooLong);
        }
        let (covered, signature) = bytes
            .split_last_chunk::<64>()
            .ok_or(LogRefusal::Malformed)?;
        let mut r = Reader::new(covered);
        if r.array::<16>().as_ref() != Some(TRUST_DOMAIN) {
            return Err(LogRefusal::Malformed);
        }
        let log_id = r.array().ok_or(LogRefusal::Malformed)?;
        let seq = r.u64().ok_or(LogRefusal::Malformed)?;
        let prev = r.array().ok_or(LogRefusal::Malformed)?;
        let kind = r.byte().ok_or(LogRefusal::Malformed)?;
        let signer = KeyId(r.array().ok_or(LogRefusal::Malformed)?);
        let body = r.prefixed().ok_or(LogRefusal::Malformed)?;
        if !r.is_empty() {
            return Err(LogRefusal::TrailingBytes);
        }
        let unsigned = Unsigned {
            log_id,
            seq,
            prev,
            signer,
            body: Body::read(kind, body)?,
        };
        Ok(Self {
            unsigned,
            signature: *signature,
            bytes: bytes.to_vec(),
        })
    }

    /// Its parts before the signature.
    #[must_use]
    pub const fn unsigned(&self) -> &Unsigned {
        &self.unsigned
    }

    /// Its signature.
    #[must_use]
    pub const fn signature(&self) -> &[u8; 64] {
        &self.signature
    }

    /// `E`, exactly.
    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// `U`: what the signature covers.
    #[must_use]
    pub fn signed_part(&self) -> &[u8] {
        let end = self.bytes.len().saturating_sub(64);
        self.bytes.get(..end).unwrap_or_default()
    }

    /// `hash(E)`, SHA-256 of its bytes.
    #[must_use]
    pub fn hash(&self, crypto: &dyn Crypto) -> [u8; 32] {
        crypto.sha256(&self.bytes)
    }
}

#[cfg(test)]
#[path = "entry_tests.rs"]
mod tests;
