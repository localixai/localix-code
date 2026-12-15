//! The fake issuer's signing key: a 2048-bit RSA key made once for these tests (`openssl genrsa
//! 2048`), kept as its two primes, so an ID token is signed RS256 as the Localix Account server
//! signs one. A test key alone: it signs nothing but the fake's tokens, and the daemon trusts it
//! only because the fake's own `jwks_uri` publishes it.

use localixd_contracts::wire::base64::encode_url;
use rsa::traits::PublicKeyParts;
use rsa::{BoxedUint, Pkcs1v15Sign, PrivateKey};
use sha2::{Digest, Sha256};

/// The key's id in the fake's JWKS and every token's header.
pub(super) const KID: &str = "test-1";

const P: [&str; 4] = [
    "d25950a0983b2943a3afd82c8808006f0b50452e3b0e641c58c59e64469d174a",
    "76f43ccbb82cc4b2d789732ec3e44f99a0cde1475d94bda43cf312a376da9cfe",
    "01d2e41765d4a64e90c89fb867988cae316d18ded33c8f34d3ae6bd300e6868d",
    "d7d3c3ee4a74b3eae1cb285c860ba3aa681c979b359cfe29815d0e8ed142f45f",
];

const Q: [&str; 4] = [
    "ceb4700bdb64e50e0e509ec0467eaf40a811bba4f21fc2e40154e99d66f61fc0",
    "9b756e3dd3b5cd286fbbd06d44c59451d66c296eb68104f43780221454618441",
    "b67113be5fe5fd2b08c3f66b766e0e3cf6b810569049a2abbe33a8d863357355",
    "2d4c85e4533fe9f03f7e73c3eafbacc5f94b6e45f987dca59b3ac87eff04e967",
];

fn prime(parts: [&str; 4]) -> BoxedUint {
    let hex: String = parts.concat();
    let bytes: Vec<u8> = hex
        .as_bytes()
        .chunks(2)
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
        .collect();
    BoxedUint::from_be_slice_vartime(&bytes)
}

/// The key.
pub(super) fn key() -> PrivateKey {
    PrivateKey::from_p_q(prime(P), prime(Q), BoxedUint::from(65_537_u32)).unwrap()
}

/// The public half as a JWKS (RFC 7517 section 5).
pub(super) fn jwks(key: &PrivateKey) -> serde_json::Value {
    serde_json::json!({
        "keys": [{
            "kty": "RSA",
            "use": "sig",
            "alg": "RS256",
            "kid": KID,
            "n": encode_url(&key.n_bytes()),
            "e": encode_url(&key.e_bytes()),
        }]
    })
}

/// What a token is, in its header's `typ`: an ID token is a plain `JWT`; an access token for a
/// resource is `at+jwt` (RFC 9068 2.1), which the relay asks of every token it takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Typ {
    Id,
    Access,
}

/// `claims` as a compact JWS signed RS256 with `key`, typed `typ`.
pub(super) fn sign(key: &PrivateKey, typ: Typ, claims: &serde_json::Value) -> String {
    let typ = match typ {
        Typ::Id => "JWT",
        Typ::Access => "at+jwt",
    };
    let header = serde_json::json!({ "alg": "RS256", "kid": KID, "typ": typ });
    let head = encode_url(header.to_string().as_bytes());
    let body = encode_url(claims.to_string().as_bytes());
    format!(
        "{head}.{body}.{}",
        encode_url(&signature(key, &head, &body))
    )
}

fn signature(key: &PrivateKey, head: &str, body: &str) -> Vec<u8> {
    let digest = Sha256::digest(format!("{head}.{body}").as_bytes());
    key.sign(Pkcs1v15Sign::new::<Sha256>(), &digest).unwrap()
}

/// The claims of `token` when the fake issuer signed it, as a service that trusts the issuer
/// reads an access token: RS256 with PKCS#1 v1.5 is deterministic, so signing the same head and
/// body again must give the same signature. `None` for a token the fake did not sign.
#[must_use]
pub fn claims(token: &str) -> Option<serde_json::Value> {
    let mut parts = token.split('.');
    let (head, body, signed) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    let given = localixd_contracts::wire::base64::decode_url(signed).ok()?;
    if given != signature(&key(), head, body) {
        return None;
    }
    serde_json::from_slice(&localixd_contracts::wire::base64::decode_url(body).ok()?).ok()
}

/// The fake's published key as the relay reads an issuer's keys: what the relay of the cases
/// takes in place of a fetch of the fake's JWKS.
#[must_use]
pub fn issuer_keys() -> Vec<relay_application::IssuerKey> {
    let key = key();
    vec![relay_application::IssuerKey {
        kid: KID.to_owned(),
        n: encode_url(&key.n_bytes()),
        e: encode_url(&key.e_bytes()),
    }]
}
