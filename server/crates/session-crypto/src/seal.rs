//! The refresh token sealed at rest (docs/SESSION.md, "A session"): AES-256-GCM under the service's
//! 32-byte key (`SESSION_SERVER_SEAL_KEY`, base64url), a fresh 96-bit nonce before the ciphertext,
//! and the session's id as associated data, so a sealed token copied to another session's row
//! does not open there.

use crate::local::random_bytes;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use session_application::Sealer;
use session_domain::SessionId;

/// The nonce's length in bytes.
const NONCE: usize = 12;

/// The sealing key is not 32 bytes of base64url.
#[derive(Debug)]
pub struct KeyError;

impl std::fmt::Display for KeyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "the sealing key is not 32 bytes as base64url")
    }
}

impl std::error::Error for KeyError {}

/// The sealer, on one key.
pub struct Seal(Aes256Gcm);

impl std::fmt::Debug for Seal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Seal(..)")
    }
}

impl Seal {
    /// The sealer of the base64url key `encoded`.
    ///
    /// # Errors
    /// `KeyError` when it is not 32 bytes of base64url.
    pub fn from_base64url(encoded: &str) -> Result<Self, KeyError> {
        let key = URL_SAFE_NO_PAD
            .decode(encoded.trim())
            .map_err(|_bad| KeyError)?;
        Aes256Gcm::new_from_slice(&key)
            .map(Self)
            .map_err(|_short| KeyError)
    }
}

impl Sealer for Seal {
    fn seal(&self, id: &SessionId, plain: &str) -> Vec<u8> {
        let nonce_bytes = random_bytes(NONCE);
        let Ok(nonce) = Nonce::try_from(nonce_bytes.as_slice()) else {
            return Vec::new();
        };
        let payload = Payload {
            msg: plain.as_bytes(),
            aad: id.as_str().as_bytes(),
        };
        // Encryption with a 12-byte nonce and a short message cannot fail; an empty value would
        // not open, and ends the session at its next refresh.
        let sealed = self.0.encrypt(&nonce, payload).unwrap_or_default();
        let mut out = nonce_bytes;
        out.extend_from_slice(&sealed);
        out
    }

    fn open(&self, id: &SessionId, sealed: &[u8]) -> Option<String> {
        let (nonce, ciphertext) = sealed.split_at_checked(NONCE)?;
        let nonce = Nonce::try_from(nonce).ok()?;
        let payload = Payload {
            msg: ciphertext,
            aad: id.as_str().as_bytes(),
        };
        let plain = self.0.decrypt(&nonce, payload).ok()?;
        String::from_utf8(plain).ok()
    }
}

#[cfg(test)]
#[path = "seal_tests.rs"]
mod tests;
