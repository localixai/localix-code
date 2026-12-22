//! Bytes as lower-case hex text, as the wire, the daemon's files and its logs write them: a hash, a
//! key, an id, a secret.

use std::fmt::Write as _;

/// `bytes` as lower-case hex, two digits a byte.
#[must_use]
pub fn encode(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len().saturating_mul(2));
    for byte in bytes {
        // Writing to a `String` does not fail.
        let _written = write!(text, "{byte:02x}");
    }
    text
}
