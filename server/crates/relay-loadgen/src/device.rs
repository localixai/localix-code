//! A device as the relay knows it (docs/RELAY.md, "Admission"): an Ed25519 key, its id (the hex of
//! the first 16 bytes of SHA-256 of the public key) and the proof it signs over the relay's
//! challenge. Keys come from a seed, so a run is the same every time.

use ed25519_dalek::{Signer as _, SigningKey};
use sha2::{Digest as _, Sha256};
use std::fmt::Write as _;

/// The proof's domain (docs/RELAY.md, "Admission", 3).
const PROOF_DOMAIN: &[u8] = b"localix-relay/1 proof";

/// A device's key and id.
pub(crate) struct Device {
    key: SigningKey,
    /// The device's id, 32 lowercase hex characters.
    pub(crate) id: String,
}

impl Device {
    /// The device of `seed`.
    pub(crate) fn of(seed: &str) -> Self {
        let key = SigningKey::from_bytes(&Sha256::digest(seed.as_bytes()).into());
        let digest = Sha256::digest(key.verifying_key().as_bytes());
        let id = digest.iter().take(16).fold(String::new(), |mut id, b| {
            let _written = write!(id, "{b:02x}");
            id
        });
        Self { key, id }
    }

    /// The public key's 32 bytes.
    pub(crate) fn public(&self) -> [u8; 32] {
        self.key.verifying_key().to_bytes()
    }

    /// The signature over the proof bytes for `address`, `challenge` and the SHA-256 of the
    /// bearer, `token_digest`.
    pub(crate) fn prove(
        &self,
        address: &str,
        challenge: &[u8],
        token_digest: &[u8; 32],
    ) -> [u8; 64] {
        let mut message = Vec::with_capacity(PROOF_DOMAIN.len() + 3 + address.len() + 64);
        message.extend_from_slice(PROOF_DOMAIN);
        message.push(0);
        let len = u16::try_from(address.len()).unwrap_or(u16::MAX);
        message.extend_from_slice(&len.to_be_bytes());
        message.extend_from_slice(address.as_bytes());
        message.extend_from_slice(challenge);
        message.extend_from_slice(token_digest);
        self.key.sign(&message).to_bytes()
    }
}

/// SHA-256 of a bearer token, as the proof binds it.
pub(crate) fn token_digest(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}
