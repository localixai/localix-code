//! The cryptography the relay's rules take from outside (LS-CORE-3): SHA-256, and Ed25519 checked
//! by the strict rules. The proof of a device's key and every entry of an account's trust log are
//! checked through it; the adapter is `infra-crypto`'s, and a test may bring its own.

/// SHA-256 and strict Ed25519.
pub trait Crypto: Send + Sync {
    /// SHA-256 of `bytes`.
    fn sha256(&self, bytes: &[u8]) -> [u8; 32];
    /// Whether `signature` is the Ed25519 signature of `message` by `key`, by the strict rules: a
    /// key of small order or a signature not in canonical form never verifies.
    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool;
}
