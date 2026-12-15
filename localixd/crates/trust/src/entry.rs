//! A log entry: its unsigned form `U`, the signed entry `E = U || Ed25519(signer, U)` and its
//! hash, written and read byte for byte (`docs/trust.md`, "Entries"). Reading is strict: an
//! unknown kind, a short field, a byte left over or more than 1 KiB is refused, so one entry has
//! one form and one hash.

use localixd_e2e::device::DeviceKey;

use crate::bytes::{Limit, Reader, Text, Writer};
use crate::ids::{Hash, KeyId, LogId};
use crate::record::{DeviceRecord, SIGNATURE_BYTES};

/// The first 16 bytes of every entry: `"localix-trust/1" 0x00`.
pub const MAGIC: &[u8; 16] = b"localix-trust/1\0";

/// The greatest length of a signed entry in bytes.
pub const MAX_ENTRY_BYTES: usize = 1024;

/// An entry's kind, its one byte.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// The log's first entry: its first device, signed by itself.
    Genesis = 1,
    /// A device joins.
    AddDevice = 2,
    /// A device or an unused enrolment key is removed.
    Remove = 3,
    /// A device is renamed.
    Rename = 4,
    /// A one-time key a new machine may join with, unattended.
    EnrollKey = 5,
}

/// An enrolment key as an `enroll_key` entry records it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnrollKey {
    /// The key's Ed25519 public half; its private half is handed to the new machine once.
    pub key: [u8; 32],
    /// Seconds since the Unix epoch after which the relay takes no entry it signs.
    pub expires_at: u64,
    /// What the person named it for.
    pub label: Text,
}

/// What an entry says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    /// The first device.
    Genesis(DeviceRecord),
    /// A device that joins.
    AddDevice(DeviceRecord),
    /// The id of a device or of an enrolment key to remove.
    Remove(KeyId),
    /// A device's id and its new name.
    Rename(KeyId, Text),
    /// A new enrolment key.
    EnrollKey(EnrollKey),
}

impl Body {
    /// The entry's kind.
    #[must_use]
    pub const fn kind(&self) -> Kind {
        match self {
            Self::Genesis(_) => Kind::Genesis,
            Self::AddDevice(_) => Kind::AddDevice,
            Self::Remove(_) => Kind::Remove,
            Self::Rename(..) => Kind::Rename,
            Self::EnrollKey(_) => Kind::EnrollKey,
        }
    }

    fn bytes(&self) -> Vec<u8> {
        let mut out = Writer::default();
        match self {
            Self::Genesis(record) | Self::AddDevice(record) => record.write(&mut out),
            Self::Remove(id) => {
                out.raw(id.as_bytes());
            }
            Self::Rename(id, name) => {
                out.raw(id.as_bytes()).text(name);
            }
            Self::EnrollKey(key) => {
                out.raw(&key.key).number(key.expires_at).text(&key.label);
            }
        }
        out.finish()
    }

    fn read(kind: u8, bytes: &[u8]) -> Option<Self> {
        let mut input = Reader::new(bytes);
        let body = match kind {
            1 => Self::Genesis(DeviceRecord::read(&mut input)?),
            2 => Self::AddDevice(DeviceRecord::read(&mut input)?),
            3 => Self::Remove(KeyId::from_bytes(input.take()?)),
            4 => Self::Rename(KeyId::from_bytes(input.take()?), input.text(Limit::Name)?),
            5 => Self::EnrollKey(EnrollKey {
                key: input.take()?,
                expires_at: input.number()?,
                label: input.text(Limit::Label)?,
            }),
            _ => return None,
        };
        input.rest().is_empty().then_some(body)
    }
}

/// An entry before its signature.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unsigned {
    /// The log it belongs to.
    pub log: LogId,
    /// Its place, from 1.
    pub seq: u64,
    /// The hash of the entry before it; zeros for a genesis.
    pub prev: Hash,
    /// The id of the key that signs it.
    pub signer: KeyId,
    /// What it says.
    pub body: Body,
}

impl Unsigned {
    /// `U`, the bytes the signature covers.
    #[must_use]
    pub fn bytes(&self) -> Vec<u8> {
        Writer::default()
            .raw(MAGIC)
            .raw(self.log.as_bytes())
            .number(self.seq)
            .raw(self.prev.as_bytes())
            .byte(self.body.kind() as u8)
            .raw(self.signer.as_bytes())
            .field(&self.body.bytes())
            .finish()
    }

    /// The entry signed by `key`, whose id must be the signer's for the log to take it.
    #[must_use]
    pub fn sign(self, key: &DeviceKey) -> Entry {
        let mut bytes = self.bytes();
        let signature = key.sign(&bytes);
        bytes.extend_from_slice(&signature);
        Entry {
            hash: Hash::of(&bytes),
            unsigned: self,
            signature,
            bytes,
        }
    }
}

/// Why bytes are no entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Malformed {
    /// Longer than [`MAX_ENTRY_BYTES`].
    #[error("longer than 1 KiB")]
    TooLong,
    /// Not an entry of this format: the magic, a field, the kind or a byte left over.
    #[error("not an entry")]
    Form,
}

/// A signed entry, `E`, as it is stored and sent. Its signature is checked against the log's
/// state when it is applied, not here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    unsigned: Unsigned,
    signature: [u8; SIGNATURE_BYTES],
    bytes: Vec<u8>,
    hash: Hash,
}

impl Entry {
    /// Reads `E` strictly.
    ///
    /// # Errors
    /// [`Malformed`] when the bytes are not one whole entry of this format.
    pub fn parse(bytes: &[u8]) -> Result<Self, Malformed> {
        if bytes.len() > MAX_ENTRY_BYTES {
            return Err(Malformed::TooLong);
        }
        let mut input = Reader::new(bytes);
        let unsigned = read_unsigned(&mut input).ok_or(Malformed::Form)?;
        let signature = input.take::<SIGNATURE_BYTES>().ok_or(Malformed::Form)?;
        if !input.rest().is_empty() {
            return Err(Malformed::Form);
        }
        Ok(Self {
            unsigned,
            signature,
            bytes: bytes.to_vec(),
            hash: Hash::of(bytes),
        })
    }

    /// The entry's fields.
    #[must_use]
    pub const fn unsigned(&self) -> &Unsigned {
        &self.unsigned
    }

    /// The signature over `U`.
    #[must_use]
    pub const fn signature(&self) -> &[u8; SIGNATURE_BYTES] {
        &self.signature
    }

    /// `E`, the bytes stored and sent.
    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// `U`, the bytes the signature covers.
    #[must_use]
    pub fn signed_part(&self) -> &[u8] {
        self.bytes
            .get(..self.bytes.len().saturating_sub(SIGNATURE_BYTES))
            .unwrap_or_default()
    }

    /// The SHA-256 of `E`.
    #[must_use]
    pub const fn hash(&self) -> Hash {
        self.hash
    }

    /// The entry's place in its log.
    #[must_use]
    pub const fn seq(&self) -> u64 {
        self.unsigned.seq
    }
}

fn read_unsigned(input: &mut Reader<'_>) -> Option<Unsigned> {
    if &input.take::<16>()? != MAGIC {
        return None;
    }
    let log = LogId::from_bytes(input.take()?);
    let seq = input.number()?;
    let prev = Hash::from_bytes(input.take()?);
    let kind = input.byte()?;
    let signer = KeyId::from_bytes(input.take()?);
    let body = Body::read(kind, input.field()?)?;
    Some(Unsigned {
        log,
        seq,
        prev,
        signer,
        body,
    })
}
