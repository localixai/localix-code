//! Proof of possession (DPoP, RFC 9449; the Localix Account's contract, "Proof of possession"):
//! the daemon's own Ed25519 key, which every request that makes or uses its grant proves (the
//! device authorization, every token request, UserInfo), and the proof itself, a compact JWS in
//! the `DPoP` header. The key is its own: not the Noise key of the link, not the device key that
//! signs the trust log, so no signature made for one protocol can be taken in another. Signing is
//! `e2e`'s Ed25519 (one implementation of the curve, R2); the key's seed comes from an attempt's
//! [`Seed`](crate::Seed), and each proof's `jti` and `iat` from the machine (P1).

use std::fmt;

use localixd_contracts::wire::base64::{decode_url, encode_url};
use localixd_e2e::device::DeviceKey;
use serde_json::json;
use sha2::{Digest as _, Sha256};
use zeroize::Zeroizing;

use crate::io::Seed;
use crate::secrets::Secret;

/// The bytes of the key's seed.
const SEED_BYTES: usize = 32;

/// The daemon's DPoP key, stored in [`DeviceKey`] so its signing key is zeroized on drop and
/// never shows in a log (S7).
pub struct DpopKey(DeviceKey);

impl Clone for DpopKey {
    fn clone(&self) -> Self {
        Self(DeviceKey::from_seed(&self.0.seed()))
    }
}

impl PartialEq for DpopKey {
    fn eq(&self, other: &Self) -> bool {
        self.0.public() == other.0.public()
    }
}

impl Eq for DpopKey {}

impl fmt::Debug for DpopKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("DpopKey").field(&self.thumbprint()).finish()
    }
}

impl DpopKey {
    /// The key of a 32-byte seed.
    #[must_use]
    pub fn from_seed(seed: [u8; SEED_BYTES]) -> Self {
        Self(DeviceKey::from_seed(&seed))
    }

    /// The key `account.json` keeps as `text` (its seed, base64url); `None` for anything else.
    #[must_use]
    pub fn from_text(text: &str) -> Option<Self> {
        let seed = Zeroizing::new(decode_url(text).ok()?);
        let bytes = Zeroizing::new(<[u8; SEED_BYTES]>::try_from(seed.as_slice()).ok()?);
        Some(Self(DeviceKey::from_seed(&bytes)))
    }

    /// The seed as `account.json` keeps it, base64url.
    #[must_use]
    pub fn to_text(&self) -> Secret {
        Secret::new(encode_url(&*self.0.seed()))
    }

    /// The public key, base64url: the JWK's `x`.
    #[must_use]
    pub fn x(&self) -> String {
        encode_url(&self.0.public())
    }

    /// The key's JWK SHA-256 thumbprint (RFC 7638), base64url: the `jkt` a grant is bound to.
    #[must_use]
    pub fn thumbprint(&self) -> String {
        let canonical = format!(r#"{{"crv":"Ed25519","kty":"OKP","x":"{}"}}"#, self.x());
        encode_url(&Sha256::digest(canonical.as_bytes()))
    }

    /// A proof for `htm` on `url` (its query and fragment left out, RFC 9449 4.2) made at
    /// `iat` (seconds since the Unix epoch), named `jti`; with the access token it goes with,
    /// its hash as `ath`.
    #[must_use]
    pub fn proof(&self, htm: &str, url: &str, iat: u64, jti: &str, token: Option<&str>) -> Secret {
        let jwk = json!({ "kty": "OKP", "crv": "Ed25519", "x": encode_url(&self.0.public()) });
        let header = json!({ "typ": "dpop+jwt", "alg": "Ed25519", "jwk": jwk });
        let mut claims = json!({ "jti": jti, "htm": htm, "htu": htu(url), "iat": iat });
        if let (Some(token), Some(map)) = (token, claims.as_object_mut()) {
            map.insert("ath".to_owned(), json!(token_hash(token)));
        }
        let input = format!(
            "{}.{}",
            encode_url(header.to_string().as_bytes()),
            encode_url(claims.to_string().as_bytes())
        );
        let signature = self.0.sign(input.as_bytes());
        Secret::new(format!("{input}.{}", encode_url(&signature)))
    }
}

/// `url` without its query and fragment: a proof's `htu`.
#[must_use]
pub fn htu(url: &str) -> &str {
    url.split(['?', '#']).next().unwrap_or(url)
}

/// The base64url SHA-256 of an access token: a proof's `ath`.
#[must_use]
pub fn token_hash(token: &str) -> String {
    encode_url(&Sha256::digest(token.as_bytes()))
}

/// A proof's `jti`: 16 bytes, base64url, from the run's randomness, the key, the wall clock's
/// millisecond and the run's count of proofs, so no two proofs of one key share one, within a run
/// (the count) or across runs (the randomness), and a simulation replays them (V2).
#[must_use]
pub fn jti(run: &Seed, key: &DpopKey, unix_ms: u64, count: u64) -> String {
    let mut hash = Sha256::new();
    hash.update(b"localixd dpop jti\0");
    hash.update(run.0);
    hash.update(*key.0.seed());
    hash.update(unix_ms.to_be_bytes());
    hash.update(count.to_be_bytes());
    encode_url(&hash.finalize()[..16])
}
