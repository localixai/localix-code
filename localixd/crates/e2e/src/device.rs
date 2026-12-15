//! The device key: an Ed25519 key (RFC 8032) beside the X25519 identity, made once per daemon
//! folder, with which a daemon proves to the relay that it is the device it says it is
//! (`docs/link.md`, "Admission"). Its id is the first 16 bytes of SHA-256 of the public key as
//! 32 lower-case hex characters. The proof signs the relay's address, its challenge and the hash
//! of the bearer token the connection carries, so a proof is good for that relay, that
//! connection and that token only. Held to the interop vector byte for byte (V4,
//! `tests/device.rs`).

use ed25519_dalek::{Signature, Signer as _, SigningKey, VerifyingKey};
use sha2::{Digest as _, Sha256};
use zeroize::Zeroizing;

use crate::dh::fill_random;
use crate::error::E2eError;

/// The proof's label, signed first and followed by one zero byte.
pub const PROOF_LABEL: &[u8] = b"localix-relay/1 proof";

/// Bytes of a public key, of a seed and of a signature's halves.
pub const DEVICE_KEY_BYTES: usize = 32;

/// Bytes of a signature.
pub const SIGNATURE_BYTES: usize = 64;

/// The bytes of an Ed25519 private key in PKCS #8 before its 32-byte seed (RFC 8410 section
/// 7: version 0, the algorithm `1.3.101.112`, the seed as an octet string in an octet string).
const PKCS8_PREFIX: [u8; 16] = [
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
];

/// The length of a device key file.
pub const DEVICE_PKCS8_BYTES: usize = PKCS8_PREFIX.len() + DEVICE_KEY_BYTES;

/// The daemon's device key. The private half is zeroized on drop and never printed.
pub struct DeviceKey(SigningKey);

impl DeviceKey {
    /// A new key from the system's random source.
    ///
    /// # Errors
    /// `Random` when the random source fails.
    pub fn generate() -> Result<Self, E2eError> {
        let mut seed = Zeroizing::new([0; DEVICE_KEY_BYTES]);
        fill_random(&mut seed[..]).map_err(E2eError::Random)?;
        Ok(Self::from_seed(&seed))
    }

    /// The key of a 32-byte seed (a test vector's, or one read from disk).
    #[must_use]
    pub fn from_seed(seed: &[u8; DEVICE_KEY_BYTES]) -> Self {
        Self(SigningKey::from_bytes(seed))
    }

    /// The key of a private key in PKCS #8, as [`DeviceKey::to_pkcs8`] writes it.
    ///
    /// # Errors
    /// `Malformed` when the bytes are not the fixed Ed25519 prefix and 32 bytes.
    pub fn from_pkcs8(der: &[u8]) -> Result<Self, E2eError> {
        let seed = der
            .strip_prefix(&PKCS8_PREFIX[..])
            .and_then(|seed| <&[u8; DEVICE_KEY_BYTES]>::try_from(seed).ok())
            .ok_or(E2eError::Malformed("not an Ed25519 private key in PKCS #8"))?;
        Ok(Self::from_seed(seed))
    }

    /// The private key in PKCS #8, as the daemon keeps it in `device.key`.
    #[must_use]
    pub fn to_pkcs8(&self) -> Zeroizing<[u8; DEVICE_PKCS8_BYTES]> {
        let mut der = Zeroizing::new([0; DEVICE_PKCS8_BYTES]);
        let (prefix, seed) = der.split_at_mut(PKCS8_PREFIX.len());
        prefix.copy_from_slice(&PKCS8_PREFIX);
        seed.copy_from_slice(Zeroizing::new(self.0.to_bytes()).as_slice());
        der
    }

    /// The public key.
    #[must_use]
    pub fn public(&self) -> [u8; DEVICE_KEY_BYTES] {
        self.0.verifying_key().to_bytes()
    }

    /// The device's id: 32 lower-case hex characters ([`device_id`]).
    #[must_use]
    pub fn id(&self) -> String {
        device_id(&self.public())
    }

    /// The 32-byte seed the key is made of: what an enrolment key is handed over as, once.
    #[must_use]
    pub fn seed(&self) -> Zeroizing<[u8; DEVICE_KEY_BYTES]> {
        Zeroizing::new(self.0.to_bytes())
    }

    /// The Ed25519 signature of `message` (RFC 8032, deterministic): what the device's trust log
    /// entries and its answers in an enrolment are signed with.
    #[must_use]
    pub fn sign(&self, message: &[u8]) -> [u8; SIGNATURE_BYTES] {
        self.0.sign(message).to_bytes()
    }

    /// The proof the relay asks for: the signature of [`proof_message`].
    ///
    /// # Errors
    /// `TooLarge` for an origin longer than 65535 bytes.
    pub fn prove(
        &self,
        origin: &str,
        challenge: &[u8; DEVICE_KEY_BYTES],
        token: &str,
    ) -> Result<[u8; SIGNATURE_BYTES], E2eError> {
        let message = proof_message(origin, challenge, token)?;
        Ok(self.0.sign(&message).to_bytes())
    }
}

impl std::fmt::Debug for DeviceKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DeviceKey")
            .field("id", &self.id())
            .finish_non_exhaustive()
    }
}

/// A device's id from its public key: the first 16 bytes of its SHA-256, lower-case hex.
#[must_use]
pub fn device_id(public: &[u8; DEVICE_KEY_BYTES]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let hash = Sha256::digest(public);
    let mut id = String::with_capacity(32);
    for byte in hash.iter().take(16) {
        for nibble in [byte >> 4, byte & 0x0f] {
            id.push(char::from(
                DIGITS.get(usize::from(nibble)).copied().unwrap_or(b'0'),
            ));
        }
    }
    id
}

/// What a proof signs: [`PROOF_LABEL`], a zero byte, the origin's length as two bytes big-endian
/// and the origin, the challenge, and SHA-256 of the bearer token.
///
/// # Errors
/// `TooLarge` for an origin longer than 65535 bytes.
pub fn proof_message(
    origin: &str,
    challenge: &[u8; DEVICE_KEY_BYTES],
    token: &str,
) -> Result<Vec<u8>, E2eError> {
    let length = u16::try_from(origin.len()).map_err(|_long| E2eError::TooLarge("origin"))?;
    let mut message = Vec::with_capacity(PROOF_LABEL.len() + 3 + origin.len() + 64);
    message.extend_from_slice(PROOF_LABEL);
    message.push(0);
    message.extend_from_slice(&length.to_be_bytes());
    message.extend_from_slice(origin.as_bytes());
    message.extend_from_slice(challenge);
    message.extend_from_slice(&Sha256::digest(token.as_bytes()));
    Ok(message)
}

/// Whether `signature` is `public`'s signature of `message` by RFC 8032's strict verification: a
/// small-order key or a non-canonical signature is refused.
#[must_use]
pub fn verify(
    public: &[u8; DEVICE_KEY_BYTES],
    message: &[u8],
    signature: &[u8; SIGNATURE_BYTES],
) -> bool {
    let Ok(key) = VerifyingKey::from_bytes(public) else {
        return false;
    };
    key.verify_strict(message, &Signature::from_bytes(signature))
        .is_ok()
}

/// Whether `signature` is `public`'s proof for `(origin, challenge, token)`, by RFC 8032's strict
/// verification (a signature of a small-order key or a non-canonical one is refused): what the
/// relay checks.
#[must_use]
pub fn verify_proof(
    public: &[u8; DEVICE_KEY_BYTES],
    (origin, challenge, token): (&str, &[u8; DEVICE_KEY_BYTES], &str),
    signature: &[u8; SIGNATURE_BYTES],
) -> bool {
    let Ok(message) = proof_message(origin, challenge, token) else {
        return false;
    };
    verify(public, &message, signature)
}
