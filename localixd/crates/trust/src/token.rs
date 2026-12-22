//! An enrolment key as it is handed to a new machine once: `lxe_` and, in base64url, its 32-byte
//! seed and the hash of the entry that added it to its log (`localixd devices enroll-key`,
//! `LOCALIXD_ENROLL_KEY`). The seed proves the machine to the log; the hash names the log to the
//! machine, since every entry before it hangs on the chain it ends. It is a secret: shown once,
//! never logged, and spent by the first device that joins with it.

use localixd_contracts::wire::base64::{decode_url, encode_url};
use localixd_e2e::device::DeviceKey;
use zeroize::Zeroizing;

use crate::ids::{HASH_BYTES, Hash};

/// What every enrolment key's text starts with.
pub const ENROLL_KEY_PREFIX: &str = "lxe_";

/// Bytes of the seed.
const SEED_BYTES: usize = 32;

/// An enrolment key as a new machine reads it.
#[derive(Debug)]
pub struct EnrollToken {
    /// The key: it signs the machine's own entry.
    pub key: DeviceKey,
    /// The hash of the `enroll_key` entry that added it.
    pub entry: Hash,
}

/// Why a text is no enrolment key a machine joins with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum TokenError {
    /// It is not one.
    #[error("not an enrolment key: it starts lxe_")]
    Unlike,
    /// It holds a seed alone, as keys did before they named their log.
    #[error(
        "this enrolment key was made by an older localixd and does not say which trust log it is \
         of: update localixd on the machine that made it, and make another there"
    )]
    Unnamed,
}

/// The text of the enrolment key `key`, which the entry `entry` added.
#[must_use]
pub fn enroll_key_text(key: &DeviceKey, entry: &Hash) -> Zeroizing<String> {
    let mut bytes = Zeroizing::new(Vec::with_capacity(SEED_BYTES + HASH_BYTES));
    bytes.extend_from_slice(&key.seed()[..]);
    bytes.extend_from_slice(entry.as_bytes());
    Zeroizing::new(format!("{ENROLL_KEY_PREFIX}{}", encode_url(&bytes)))
}

/// The enrolment key of `text`, surrounding space ignored.
///
/// # Errors
/// [`TokenError`] when it is not one, or one that names no log.
pub fn read_enroll_key(text: &str) -> Result<EnrollToken, TokenError> {
    let text = (text.trim().strip_prefix(ENROLL_KEY_PREFIX)).ok_or(TokenError::Unlike)?;
    let bytes = Zeroizing::new(decode_url(text).map_err(|_other| TokenError::Unlike)?);
    let (seed, entry) = (bytes.split_first_chunk::<SEED_BYTES>()).ok_or(TokenError::Unlike)?;
    if entry.is_empty() {
        return Err(TokenError::Unnamed);
    }
    let entry = <[u8; HASH_BYTES]>::try_from(entry).map_err(|_length| TokenError::Unlike)?;
    Ok(EnrollToken {
        key: DeviceKey::from_seed(seed),
        entry: Hash::from_bytes(entry),
    })
}
