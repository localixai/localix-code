//! An entry of the trust log read field by field from the format alone (`docs/trust.md`, "The
//! log"): the magic, the log, the sequence, the previous hash, the kind, the signer, the body and
//! the signature, and a device's proof of its key. The fake relay's own reader, so that the
//! daemons' reading is held to one that is not theirs.

use super::Refused;
use ed25519_dalek::{Signature, VerifyingKey};

/// What every entry starts with.
const MAGIC: &[u8; 16] = b"localix-trust/1\0";
/// What a device's proof of its key signs first.
const POP: &[u8] = b"localix-trust/1 pop\0";

/// An entry's fields, its body and its signature not yet judged.
pub(super) struct Read<'a> {
    pub(super) log_id: [u8; 16],
    pub(super) seq: u64,
    pub(super) prev: [u8; 32],
    pub(super) kind: u8,
    pub(super) signer: [u8; 16],
    pub(super) body: &'a [u8],
    pub(super) unsigned: &'a [u8],
    pub(super) signature: [u8; 64],
}

impl<'a> Read<'a> {
    pub(super) fn of(entry: &'a [u8]) -> Result<Self, Refused> {
        let mut at = Body(entry);
        if at.take::<16>()? != *MAGIC {
            return Err(Refused::Bad("malformed"));
        }
        let log_id = at.take::<16>()?;
        let seq = u64::from_be_bytes(at.take::<8>()?);
        let prev = at.take::<32>()?;
        let kind = at.take::<1>()?[0];
        let signer = at.take::<16>()?;
        let body = at.bytes()?;
        let unsigned_len = entry.len() - at.0.len();
        let signature = at.take::<64>()?;
        if !at.0.is_empty() {
            return Err(Refused::Bad("trailing_bytes"));
        }
        Ok(Self {
            log_id,
            seq,
            prev,
            kind,
            signer,
            body,
            unsigned: entry.get(..unsigned_len).unwrap_or_default(),
            signature,
        })
    }

    pub(super) fn verify(&self, key: &[u8; 32]) -> Result<(), Refused> {
        verified(key, self.unsigned, &self.signature)
    }
}

/// A cursor over bytes the format reads in order.
pub(super) struct Body<'a>(pub(super) &'a [u8]);

impl<'a> Body<'a> {
    pub(super) fn take<const N: usize>(&mut self) -> Result<[u8; N], Refused> {
        let (head, rest) = self
            .0
            .split_at_checked(N)
            .ok_or(Refused::Bad("malformed"))?;
        self.0 = rest;
        head.try_into().map_err(|_short| Refused::Bad("malformed"))
    }

    /// `u16be(len) || bytes`.
    pub(super) fn bytes(&mut self) -> Result<&'a [u8], Refused> {
        let len = usize::from(u16::from_be_bytes(self.take::<2>()?));
        let (head, rest) = self
            .0
            .split_at_checked(len)
            .ok_or(Refused::Bad("malformed"))?;
        self.0 = rest;
        Ok(head)
    }

    /// A text: UTF-8, not empty, no control characters, trimmed.
    pub(super) fn text(&mut self) -> Result<&'a str, Refused> {
        let text = std::str::from_utf8(self.bytes()?).map_err(|_bad| Refused::Bad("bad_text"))?;
        let clean = !text.is_empty() && text.trim() == text && !text.chars().any(char::is_control);
        clean.then_some(text).ok_or(Refused::Bad("bad_text"))
    }

    /// A device: its keys, name and platform, and its proof of the signing key.
    pub(super) fn device(&mut self, log_id: &[u8; 16]) -> Result<[u8; 32], Refused> {
        let start = self.0;
        let sign = self.take::<32>()?;
        self.take::<32>()?;
        self.text()?;
        self.text()?;
        let proven = start.get(..start.len() - self.0.len()).unwrap_or_default();
        let pop = self.take::<64>()?;
        let mut message = POP.to_vec();
        message.extend_from_slice(log_id);
        message.extend_from_slice(proven);
        verified(&sign, &message, &pop).map_err(|_bad| Refused::Bad("bad_pop"))?;
        Ok(sign)
    }

    pub(super) fn end(&self) -> Result<(), Refused> {
        if self.0.is_empty() {
            Ok(())
        } else {
            Err(Refused::Bad("trailing_bytes"))
        }
    }
}

fn verified(key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> Result<(), Refused> {
    let key = VerifyingKey::from_bytes(key).map_err(|_bad| Refused::Bad("bad_signature"))?;
    key.verify_strict(message, &Signature::from_bytes(signature))
        .map_err(|_bad| Refused::Bad("bad_signature"))
}
