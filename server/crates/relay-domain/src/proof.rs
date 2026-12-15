//! The proof of a device's key (docs/RELAY.md, "Admission"): the relay sends 32 random bytes,
//! the device signs, with its Ed25519 key, the domain `localix-relay/1 proof`, a zero byte, the
//! relay's address after its length (two bytes, big-endian), the challenge and the SHA-256 of the
//! bearer token. Bound to the address, a proof made for one relay is worth nothing at another; bound
//! to the token, it is worth nothing with another token; under the domain, the relay can never
//! have a device sign bytes that mean something else. A connection is challenged, then proven, or
//! closed `4403`: a typestate, so nothing reaches a proven connection's rights unproven.

use crate::Sub;
use crate::{Address, Close, DeviceId, Moment, Span};
use alloc::vec::Vec;

/// The domain that opens every signed message.
pub const PROOF_DOMAIN: &[u8] = b"localix-relay/1 proof";

/// 32 random bytes the relay sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Challenge([u8; 32]);

impl Challenge {
    /// The challenge of `bytes`.
    #[must_use]
    pub const fn new(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    /// Its bytes.
    #[must_use]
    pub const fn bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

/// The exact bytes a device signs for `challenge` at the relay of `address`, presenting a bearer
/// token whose SHA-256 is `token_digest`.
#[must_use]
pub fn proof_message(address: &Address, challenge: &Challenge, token_digest: &[u8; 32]) -> Vec<u8> {
    let address = address.as_str().as_bytes();
    // An address is at most 255 bytes (`Address::parse`), so its length always fits.
    let length = u16::try_from(address.len()).unwrap_or(u16::MAX);
    let mut message = Vec::with_capacity(PROOF_DOMAIN.len() + 3 + address.len() + 64);
    message.extend_from_slice(PROOF_DOMAIN);
    message.push(0);
    message.extend_from_slice(&length.to_be_bytes());
    message.extend_from_slice(address);
    message.extend_from_slice(challenge.bytes());
    message.extend_from_slice(token_digest);
    message
}

/// A connection whose token was admitted, waiting for the proof of its device's key.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Challenged {
    account: Sub,
    token_digest: [u8; 32],
    challenge: Challenge,
    deadline: Moment,
}

/// A connection whose device proved its key: the account of its token, the device of its key and
/// the key itself, which an enrollment request on the link must name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Proven {
    /// The account.
    pub account: Sub,
    /// The device.
    pub device: DeviceId,
    /// The device's Ed25519 public key.
    pub key: [u8; 32],
}

impl Challenged {
    /// `account`'s connection, its token's SHA-256 `token_digest`, sent `challenge` at `now`; it
    /// has `limit` to answer.
    #[must_use]
    pub fn new(
        account: Sub,
        token_digest: [u8; 32],
        challenge: Challenge,
        now: Moment,
        limit: Span,
    ) -> Self {
        Self {
            account,
            token_digest,
            challenge,
            deadline: now.after(limit),
        }
    }

    /// The challenge sent.
    #[must_use]
    pub const fn challenge(&self) -> &Challenge {
        &self.challenge
    }

    /// When the answer is too late.
    #[must_use]
    pub const fn deadline(&self) -> Moment {
        self.deadline
    }

    /// The account of the token.
    #[must_use]
    pub const fn account(&self) -> &Sub {
        &self.account
    }

    /// The bytes the device must have signed at the relay of `address`.
    #[must_use]
    pub fn message(&self, address: &Address) -> Vec<u8> {
        proof_message(address, &self.challenge, &self.token_digest)
    }

    /// The answer at `now`: `key`, whose SHA-256 is `key_digest`, and whether its signature over
    /// `message` verified.
    ///
    /// # Errors
    /// `Close::Proof` for a signature that did not verify or an answer after the deadline.
    pub fn answered(
        self,
        (key, key_digest): (&[u8; 32], &[u8; 32]),
        signed: bool,
        now: Moment,
    ) -> Result<Proven, Close> {
        if !signed || self.deadline.has_passed(now) {
            return Err(Close::Proof);
        }
        Ok(Proven {
            account: self.account,
            device: DeviceId::of_key_digest(key_digest),
            key: *key,
        })
    }
}

#[cfg(test)]
#[path = "proof_tests.rs"]
mod tests;
