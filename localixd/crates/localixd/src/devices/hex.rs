//! A browser's key as `devices.json` keeps it: its 32 bytes in hex, known by their SHA-256 in
//! hex, and its fingerprint as the browser shows it.

use localixd_e2e::{Fingerprint, PublicKey};
use sha2::{Digest, Sha256};

use super::{decode_key, encode_hex};

/// A browser's key as `devices.json` keys it: the SHA-256 of its 32 bytes, hex.
pub(crate) fn key_hash(public_key: &[u8; 32]) -> String {
    encode_hex(&Sha256::digest(public_key))
}

/// A browser's key fingerprint from its hex, as the browser shows it.
pub(super) fn fingerprint(public_hex: &str) -> Option<String> {
    let key = PublicKey::from_bytes(decode_key(public_hex)?);
    Some(Fingerprint::of(&key).to_string())
}
