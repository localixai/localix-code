//! Compact JWS with RS256 (RFC 7515, RFC 7518 3.3): a token whose header names RS256 and a `kid`
//! and no other place to find a key, its signature checked with a key of the issuer's set. The
//! service only verifies; it signs nothing. (The relay's `relay-crypto` reads its tokens the same
//! way; the contexts share no crate, so each keeps its own reader.)

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rsa::pkcs1v15::{Signature, VerifyingKey};
use rsa::sha2::Sha256;
use rsa::signature::Verifier as _;
use rsa::{BoxedUint, PublicKey};
use serde_json::{Map, Value};

/// Header members that would point the reader at another key: never honoured, always refused.
const KEY_POINTERS: [&str; 5] = ["jku", "jwk", "x5u", "x5c", "crit"];

/// A token split, its header decoded, its signature not yet checked.
pub(crate) struct Parsed {
    header: Map<String, Value>,
    input: String,
    signature: Vec<u8>,
}

impl Parsed {
    /// The `kid` of an RS256 header that names no other key source and is not an RFC 9068 access
    /// token (`at+jwt`), so an access token is never accepted as an ID or logout token.
    pub(crate) fn rs256_kid(&self) -> Option<&str> {
        let alg = self.header.get("alg").and_then(Value::as_str);
        let pointer = KEY_POINTERS.iter().any(|k| self.header.contains_key(*k));
        let access_typ = self
            .header
            .get("typ")
            .and_then(Value::as_str)
            .is_some_and(|t| {
                t.eq_ignore_ascii_case("at+jwt") || t.eq_ignore_ascii_case("application/at+jwt")
            });
        (alg == Some("RS256") && !pointer && !access_typ)
            .then(|| self.header.get("kid").and_then(Value::as_str))
            .flatten()
    }

    /// Whether `key` signed the token.
    pub(crate) fn signed_by(&self, key: &VerifyingKey<Sha256>) -> bool {
        Signature::try_from(self.signature.as_slice())
            .is_ok_and(|s| key.verify(self.input.as_bytes(), &s).is_ok())
    }
}

/// Splits `token`; anything but three base64url parts with a JSON object header is none.
pub(crate) fn parse(token: &str) -> Option<Parsed> {
    let mut parts = token.split('.');
    let (h, c, s) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    let header = URL_SAFE_NO_PAD.decode(h).ok()?;
    let header = serde_json::from_slice::<Value>(&header)
        .ok()?
        .as_object()
        .cloned()?;
    Some(Parsed {
        header,
        input: format!("{h}.{c}"),
        signature: URL_SAFE_NO_PAD.decode(s).ok()?,
    })
}

/// The public key of an RSA JWK's base64url `n` and `e`.
pub(crate) fn public_key(n: &str, e: &str) -> Option<VerifyingKey<Sha256>> {
    // Public values: the variable-time decoding is fine for them.
    let n = BoxedUint::from_be_slice_vartime(&URL_SAFE_NO_PAD.decode(n).ok()?);
    let e = BoxedUint::from_be_slice_vartime(&URL_SAFE_NO_PAD.decode(e).ok()?);
    PublicKey::new(n, e).ok().map(VerifyingKey::new)
}

#[cfg(test)]
#[path = "jws_tests.rs"]
mod tests;
