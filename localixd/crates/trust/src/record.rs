//! A device as the log records it (`D`): its signing key, its Noise key, its name and platform,
//! and its proof of possession, the signing key's signature over all of these and the log's id,
//! so a record cannot be lifted into another log or given another device's Noise key.

use localixd_e2e::device::{DeviceKey, verify};

use crate::bytes::{Limit, Reader, Text, Writer};
use crate::ids::{KeyId, LogId};

/// What a record's proof of possession signs, before its fields.
const POP_CONTEXT: &[u8] = b"localix-trust/1 pop\0";

/// Bytes of an Ed25519 signature.
pub const SIGNATURE_BYTES: usize = 64;

/// A device's record in the log, held by a genesis or an `add_device`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceRecord {
    /// The Ed25519 key that signs the device's entries and enrolment answers.
    pub sign: [u8; 32],
    /// The X25519 key the device's streams are opened with (Noise IK).
    pub noise: [u8; 32],
    /// The device's name, as a person sees it.
    pub name: Text,
    /// The device's platform: `macos`, `linux`, `windows`, `ios`, `android`, `browser`.
    pub platform: Text,
    /// The signing key's proof of possession ([`pop_message`]).
    pub pop: [u8; SIGNATURE_BYTES],
}

/// What a record's proof of possession signs: `"localix-trust/1 pop" 0x00 || log_id ||
/// sign_pub || noise_pub || str name || str platform`.
#[must_use]
pub fn pop_message(
    log: &LogId,
    sign: &[u8; 32],
    noise: &[u8; 32],
    name: &Text,
    platform: &Text,
) -> Vec<u8> {
    Writer::default()
        .raw(POP_CONTEXT)
        .raw(log.as_bytes())
        .raw(sign)
        .raw(noise)
        .text(name)
        .text(platform)
        .finish()
}

impl DeviceRecord {
    /// The record of the device `key` in the log `log`, its proof signed by `key`.
    #[must_use]
    pub fn signed(
        key: &DeviceKey,
        log: &LogId,
        noise: [u8; 32],
        name: Text,
        platform: Text,
    ) -> Self {
        let sign = key.public();
        let pop = key.sign(&pop_message(log, &sign, &noise, &name, &platform));
        Self {
            sign,
            noise,
            name,
            platform,
            pop,
        }
    }

    /// The device's id, its signing key's.
    #[must_use]
    pub fn id(&self) -> KeyId {
        KeyId::of(&self.sign)
    }

    /// Whether the proof of possession holds for the log `log`.
    #[must_use]
    pub fn pop_holds(&self, log: &LogId) -> bool {
        let message = pop_message(log, &self.sign, &self.noise, &self.name, &self.platform);
        verify(&self.sign, &message, &self.pop)
    }

    /// Writes the record as `sign_pub || noise_pub || str name || str platform || pop`.
    pub(crate) fn write(&self, out: &mut Writer) {
        out.raw(&self.sign)
            .raw(&self.noise)
            .text(&self.name)
            .text(&self.platform)
            .raw(&self.pop);
    }

    /// Reads a record written by [`write`](Self::write).
    pub(crate) fn read(input: &mut Reader<'_>) -> Option<Self> {
        Some(Self {
            sign: input.take()?,
            noise: input.take()?,
            name: input.text(Limit::Name)?,
            platform: input.text(Limit::Platform)?,
            pop: input.take()?,
        })
    }
}
