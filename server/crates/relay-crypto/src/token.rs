//! The relay's crypto adapters (docs/RELAY.md, "Admission", "Trust log"): Ed25519 checked by
//! the strict rules (no key of small order, no signature out of canonical form), SHA-256, random
//! bytes from the operating system, and an access token read against the issuer's published keys:
//! RS256 with a known `kid` and no key source of its own, `typ` `at+jwt` (RFC 9068 2.1), and the
//! claims the relay judges.

use crate::jwt::{parse, public_key};
use ed25519_dalek::{Signature, VerifyingKey};
use relay_application::{Entropy, IssuerKey, TokenRead, TokenReader};
use relay_domain::{Crypto, TokenClaims};
use rsa::pkcs1v15::VerifyingKey as RsaVerifyingKey;
use rsa::sha2::Sha256 as RsaSha256;
use serde_json::{Map, Value};
use sha2::{Digest as _, Sha256};
use std::collections::BTreeMap;
use std::sync::{OnceLock, PoisonError, RwLock};

/// The most parsed RSA verifying keys kept in memory at once.
const RSA_CACHE_MAX: usize = 64;

type RsaKeyCache = RwLock<BTreeMap<(String, String), Option<RsaVerifyingKey<RsaSha256>>>>;

fn rsa_cache() -> &'static RsaKeyCache {
    static CACHE: OnceLock<RsaKeyCache> = OnceLock::new();
    CACHE.get_or_init(RwLock::default)
}

/// Checks whether `parsed` was signed by the RSA key `(n, e)`, caching the parsed verifying key.
fn verify_cached(parsed: &crate::jwt::Parsed, n: &str, e: &str) -> bool {
    let cache = rsa_cache();
    {
        let map = cache.read().unwrap_or_else(PoisonError::into_inner);
        if let Some(entry) = map
            .iter()
            .find(|((cn, ce), _)| cn == n && ce == e)
            .map(|(_, v)| v)
        {
            return entry.as_ref().is_some_and(|k| parsed.signed_by(k));
        }
    }
    let parsed_key = public_key(n, e);
    let signed = parsed_key.as_ref().is_some_and(|k| parsed.signed_by(k));
    let mut map = cache.write().unwrap_or_else(PoisonError::into_inner);
    if map.len() >= RSA_CACHE_MAX {
        map.clear();
    }
    map.insert((n.to_owned(), e.to_owned()), parsed_key);
    signed
}

/// Ed25519 and SHA-256: the proof of a device's key and every entry of the trust logs.
#[derive(Clone, Copy, Debug, Default)]
pub struct Ed25519Sha256;

impl Crypto for Ed25519Sha256 {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        Sha256::digest(bytes).into()
    }

    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        VerifyingKey::from_bytes(key).is_ok_and(|key| {
            key.verify_strict(message, &Signature::from_bytes(signature))
                .is_ok()
        })
    }
}

/// Random bytes from the operating system's source.
#[derive(Clone, Copy, Debug, Default)]
pub struct OsEntropy;

impl Entropy for OsEntropy {
    fn bytes(&self) -> [u8; 32] {
        let mut bytes = [0u8; 32];
        // The source does not fail on the systems the relay runs on once the process started;
        // were it to, an all-zero value would be a guessable id, so the process stops instead.
        if let Err(error) = getrandom::fill(&mut bytes) {
            panic_on_no_entropy(error);
        }
        bytes
    }
}

/// The operating system gave no random bytes: nothing the relay makes may be guessable, so it
/// stops rather than go on.
#[expect(
    clippy::panic,
    reason = "a relay with no random source would hand out guessable ids and tickets"
)]
fn panic_on_no_entropy(error: getrandom::Error) -> ! {
    panic!("the operating system's random source failed: {error}")
}

/// Reads the account service's access tokens.
#[derive(Clone, Copy, Debug, Default)]
pub struct AccessTokenReader;

impl TokenReader for AccessTokenReader {
    fn read(&self, token: &str, keys: &[IssuerKey]) -> TokenRead {
        let Some(parsed) = parse(token) else {
            return TokenRead::Bad;
        };
        let typ = parsed.header.get("typ").and_then(Value::as_str);
        let typed = typ.is_some_and(|t| {
            t.eq_ignore_ascii_case("at+jwt") || t.eq_ignore_ascii_case("application/at+jwt")
        });
        let Some(kid) = parsed.rs256_kid().filter(|_| typed) else {
            return TokenRead::Bad;
        };
        let Some(key) = keys.iter().find(|k| k.kid == kid) else {
            return TokenRead::UnknownKey;
        };
        let signed = verify_cached(&parsed, &key.n, &key.e);
        match claims(&parsed.claims).filter(|_| signed) {
            Some(claims) => TokenRead::Claims(claims),
            None => TokenRead::Bad,
        }
    }
}

/// The claims the relay judges; `aud` may be one string or an array (RFC 7519 4.1.3).
fn claims(c: &Map<String, Value>) -> Option<TokenClaims> {
    let text = |k: &str| c.get(k).and_then(Value::as_str).map(String::from);
    let aud = match c.get("aud")? {
        Value::String(one) => vec![one.clone()],
        Value::Array(many) => many
            .iter()
            .filter_map(Value::as_str)
            .map(String::from)
            .collect(),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Object(_) => return None,
    };
    Some(TokenClaims {
        iss: text("iss")?,
        aud,
        client_id: text("client_id")?,
        sub: text("sub")?,
        exp: c.get("exp").and_then(Value::as_u64)?,
        gid: c.get("gid").and_then(Value::as_str).map(str::to_owned),
    })
}

#[cfg(test)]
#[path = "token_tests.rs"]
mod tests;
