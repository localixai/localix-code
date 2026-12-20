//! Compact JWS verification with RS256 (RFC 7515, RFC 7518 3.3) shared by the relay and the
//! session adapters. Every verification names a [`TokenKind`] so an access token (`at+jwt`) is
//! never accepted as an ID or logout token and an ID or logout token is never accepted as an
//! access token. Key pointers (`jku`, `jwk`, `x5u`, `x5c`, `crit`) are always refused.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rsa::pkcs1v15::{Signature, VerifyingKey};
use rsa::sha2::Sha256;
use rsa::signature::Verifier as _;
use rsa::{BoxedUint, PublicKey};
use serde_json::{Map, Value};

/// Header members that would point the reader at another key: never honoured, always refused.
const KEY_POINTERS: [&str; 5] = ["jku", "jwk", "x5u", "x5c", "crit"];

/// The kind of token a caller expects to verify.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenKind {
    /// An RFC 9068 access token (`typ` must be `at+jwt` or `application/at+jwt`).
    Access,
    /// An OpenID Connect ID token (`at+jwt` refused).
    Id,
    /// An OpenID Connect Back-Channel Logout token (`at+jwt` refused).
    Logout,
}

/// A compact JWS split and decoded, its signature not yet checked.
#[derive(Debug)]
pub struct Parsed {
    header: Map<String, Value>,
    claims: Map<String, Value>,
    input: String,
    signature: Vec<u8>,
}

impl Parsed {
    /// Decoded JSON object header.
    #[must_use]
    pub fn header(&self) -> &Map<String, Value> {
        &self.header
    }

    /// Decoded JSON object payload.
    #[must_use]
    pub fn claims(&self) -> &Map<String, Value> {
        &self.claims
    }

    /// The `kid` of an RS256 header that names no key pointer and satisfies `kind`'s `typ` rule.
    #[must_use]
    pub fn rs256_kid(&self, kind: TokenKind) -> Option<&str> {
        let alg = self.header.get("alg").and_then(Value::as_str);
        let pointer = KEY_POINTERS.iter().any(|k| self.header.contains_key(*k));
        let typ_ok = self.typ_matches(kind);
        (alg == Some("RS256") && !pointer && typ_ok)
            .then(|| self.header.get("kid").and_then(Value::as_str))
            .flatten()
    }

    fn typ_matches(&self, kind: TokenKind) -> bool {
        let typ = match self.header.get("typ") {
            None => None,
            Some(Value::String(t)) => Some(t.to_ascii_lowercase()),
            Some(_) => return false,
        };
        let typ = typ
            .as_deref()
            .map(|t| t.strip_prefix("application/").unwrap_or(t));
        match kind {
            TokenKind::Access => typ == Some("at+jwt"),
            TokenKind::Id => matches!(typ, None | Some("jwt")),
            TokenKind::Logout => matches!(typ, None | Some("jwt" | "logout+jwt")),
        }
    }

    /// Whether `key` signed the token.
    #[must_use]
    pub fn signed_by(&self, key: &VerifyingKey<Sha256>) -> bool {
        Signature::try_from(self.signature.as_slice())
            .is_ok_and(|s| key.verify(self.input.as_bytes(), &s).is_ok())
    }
}

/// Splits and decodes `token`; anything other than three base64url parts with JSON objects is
/// `None`.
#[must_use]
pub fn parse(token: &str) -> Option<Parsed> {
    let mut parts = token.split('.');
    let (h, c, s) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    let object = |text: &str| -> Option<Map<String, Value>> {
        let bytes = URL_SAFE_NO_PAD.decode(text).ok()?;
        serde_json::from_slice::<Value>(&bytes)
            .ok()?
            .as_object()
            .cloned()
    };
    Some(Parsed {
        header: object(h)?,
        claims: object(c)?,
        input: format!("{h}.{c}"),
        signature: URL_SAFE_NO_PAD.decode(s).ok()?,
    })
}

/// The RSA verifying key of a JWK's base64url `n` and `e`.
#[must_use]
pub fn public_key(n: &str, e: &str) -> Option<VerifyingKey<Sha256>> {
    // Public values: the variable-time decoding is fine for them.
    let n = BoxedUint::from_be_slice_vartime(&URL_SAFE_NO_PAD.decode(n).ok()?);
    let e = BoxedUint::from_be_slice_vartime(&URL_SAFE_NO_PAD.decode(e).ok()?);
    PublicKey::new(n, e).ok().map(VerifyingKey::new)
}

#[cfg(test)]
#[path = "lib_tests.rs"]
mod tests;
