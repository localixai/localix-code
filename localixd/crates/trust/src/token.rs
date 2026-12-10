//! An enrolment key as it is handed to a new machine once: `lxe_` and its 32-byte seed in
//! base64url (`localixd devices enroll-key`, `LOCALIXD_ENROLL_KEY`). It is a secret: shown once,
//! never logged, and spent by the first device that joins with it.

use localixd_contracts::wire::base64::{decode_url, encode_url};
use localixd_e2e::device::DeviceKey;
use zeroize::Zeroizing;

/// What every enrolment key's text starts with.
pub const ENROLL_KEY_PREFIX: &str = "lxe_";

/// The text of the enrolment key `key`.
#[must_use]
pub fn enroll_key_text(key: &DeviceKey) -> Zeroizing<String> {
    let seed = key.seed();
    Zeroizing::new(format!("{ENROLL_KEY_PREFIX}{}", encode_url(&seed[..])))
}

/// The enrolment key of `text`, surrounding space ignored; `None` when it is not one.
#[must_use]
pub fn read_enroll_key(text: &str) -> Option<DeviceKey> {
    let seed = Zeroizing::new(decode_url(text.trim().strip_prefix(ENROLL_KEY_PREFIX)?).ok()?);
    let seed = Zeroizing::new(<[u8; 32]>::try_from(seed.as_slice()).ok()?);
    Some(DeviceKey::from_seed(&seed))
}
