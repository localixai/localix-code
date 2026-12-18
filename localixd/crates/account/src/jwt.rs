//! The ID token checked (OpenID Connect Core 1.0 section 3.1.3.7): its signature against the
//! issuer's keys (RS256 alone, RFC 7518 section 3.3, the algorithm every party must take; `none`
//! and every other `alg` refused, so a token cannot choose how it is checked), then `iss`, `aud`
//! (with `azp` when there are several), `exp` and the attempt's `nonce`. What it says of the
//! person is read only after all of that passed.

use localixd_contracts::ext::account::{CLIENT_ID, Issuer};
use localixd_contracts::wire::base64::decode_url;
use rsa::{BoxedUint, Pkcs1v15Sign, PublicKey};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

/// Who the token names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claims {
    /// `sub`.
    pub subject: String,
    /// `email`, when given.
    pub email: Option<String>,
    /// `email_verified`, when given.
    pub email_verified: Option<bool>,
    /// `name`, when given.
    pub name: Option<String>,
}

/// What the token must say.
#[derive(Debug, Clone, Copy)]
pub struct Expect<'a> {
    /// The issuer.
    pub issuer: &'a Issuer,
    /// The attempt's `nonce`, when it sent one (a browser's attempt does; the device grant has
    /// no place for one, RFC 8628 section 3.1).
    pub nonce: Option<&'a str>,
    /// The wall clock now, in milliseconds since the Unix epoch.
    pub unix_ms: u64,
}

/// How far the issuer's clock and ours may disagree on `exp`.
const SKEW_SECONDS: u64 = 60;
/// Maximum byte length of an RSA modulus/exponent after stripping leading zeros (8192-bit cap, S6).
const MAX_RSA_BYTES: usize = 1024;

#[derive(Deserialize)]
struct Header {
    alg: String,
    kid: Option<String>,
}

#[derive(Deserialize)]
struct Keys {
    keys: Vec<Key>,
}

#[derive(Deserialize)]
struct Key {
    kty: String,
    kid: Option<String>,
    n: Option<String>,
    e: Option<String>,
}

#[derive(Deserialize)]
struct Body {
    iss: String,
    sub: String,
    aud: Value,
    exp: u64,
    azp: Option<String>,
    nonce: Option<String>,
    email: Option<String>,
    email_verified: Option<Value>,
    name: Option<String>,
}

fn part(text: &str, what: &str) -> Result<Vec<u8>, String> {
    decode_url(text).map_err(|error| format!("the ID token's {what}: {error}"))
}

/// The claims of `token`, checked against `jwks` (the issuer's key set) and `expect`.
///
/// # Errors
/// Why the token is refused, in words that never hold the token.
pub fn verify(token: &str, jwks: &[u8], expect: Expect<'_>) -> Result<Claims, String> {
    let mut parts = token.split('.');
    let (Some(head), Some(body), Some(signature), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err("the ID token is not three parts".to_owned());
    };
    let header: Header = serde_json::from_slice(&part(head, "header")?)
        .map_err(|error| format!("the ID token's header: {error}"))?;
    if header.alg != "RS256" {
        return Err(format!(
            "the ID token is signed with {:?}, not RS256",
            header.alg
        ));
    }
    let key = key(jwks, header.kid.as_deref())?;
    let signed = Sha256::digest(format!("{head}.{body}").as_bytes());
    key.verify(
        Pkcs1v15Sign::new::<Sha256>(),
        &signed,
        &part(signature, "signature")?,
    )
    .map_err(|error| format!("the ID token's signature does not hold ({error})"))?;
    let body: Body = serde_json::from_slice(&part(body, "body")?)
        .map_err(|error| format!("the ID token's claims: {error}"))?;
    claims(body, expect)
}

/// The RSA key of `jwks` named `kid`, or its only RSA key when the token names none.
fn key(jwks: &[u8], kid: Option<&str>) -> Result<PublicKey, String> {
    let keys: Keys = serde_json::from_slice(jwks)
        .map_err(|error| format!("the issuer's keys are not readable: {error}"))?;
    let mut rsa = keys.keys.into_iter().filter(|key| key.kty == "RSA");
    let found = match kid {
        Some(kid) => rsa.find(|key| key.kid.as_deref() == Some(kid)),
        None => match (rsa.next(), rsa.next()) {
            (Some(only), None) => Some(only),
            _ => None,
        },
    };
    let Some(Key {
        n: Some(n),
        e: Some(e),
        ..
    }) = found
    else {
        return Err("no key of the issuer signed the ID token".to_owned());
    };
    let n = rsa_uint(&part(&n, "key's modulus")?, "modulus")?;
    let e = rsa_uint(&part(&e, "key's exponent")?, "exponent")?;
    PublicKey::new(n, e).map_err(|error| format!("the issuer's key is not usable: {error}"))
}

/// Decodes an unsigned big-endian RSA component, stripping leading zeros and bounding its size so
/// padded JWKS values cannot trigger excessive bigint allocation (S6).
fn rsa_uint(bytes: &[u8], what: &str) -> Result<BoxedUint, String> {
    let start = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
    let trimmed = bytes.get(start..).unwrap_or_default();
    if trimmed.is_empty() || trimmed.len() > MAX_RSA_BYTES {
        return Err(format!("the issuer's key {what} has an invalid length"));
    }
    Ok(BoxedUint::from_be_slice_vartime(trimmed))
}

fn claims(body: Body, expect: Expect<'_>) -> Result<Claims, String> {
    if body.iss != expect.issuer.as_str() {
        return Err(format!("the ID token was issued by {:?}", body.iss));
    }
    let audience: Vec<&str> = match &body.aud {
        Value::String(one) => vec![one.as_str()],
        Value::Array(many) => many
            .iter()
            .map(Value::as_str)
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| "the ID token's audience holds a non-string entry".to_owned())?,
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Object(_) => Vec::new(),
    };
    if !audience.contains(&CLIENT_ID) {
        return Err("the ID token is not for this daemon (aud)".to_owned());
    }
    if audience.len() > 1 && body.azp.as_deref() != Some(CLIENT_ID) {
        return Err(
            "the ID token is for several parties and not authorized for this one (azp)".to_owned(),
        );
    }
    let now = expect.unix_ms / 1000;
    if body.exp.saturating_add(SKEW_SECONDS) <= now {
        return Err("the ID token has expired".to_owned());
    }
    if expect
        .nonce
        .is_some_and(|nonce| body.nonce.as_deref() != Some(nonce))
    {
        return Err("the ID token is not this attempt's (nonce)".to_owned());
    }
    Ok(Claims {
        subject: body.sub,
        email: body.email,
        email_verified: crate::profile::verified(body.email_verified.as_ref()),
        name: body.name,
    })
}

#[cfg(test)]
mod tests {
    use super::{Body, Expect, claims};
    use localixd_contracts::ext::account::{CLIENT_ID, Issuer};
    use serde_json::json;

    #[test]
    fn non_string_audience_entry_is_refused() {
        let issuer = Issuer::try_from("https://id.example".to_owned()).expect("issuer");
        let body = Body {
            iss: issuer.as_str().to_owned(),
            sub: "sub-1".to_owned(),
            aud: json!([CLIENT_ID, 42]),
            exp: 2_000_000_000,
            azp: Some(CLIENT_ID.to_owned()),
            nonce: None,
            email: None,
            email_verified: None,
            name: None,
        };
        let err = claims(
            body,
            Expect {
                issuer: &issuer,
                nonce: None,
                unix_ms: 1_900_000_000_000,
            },
        )
        .expect_err("non-string aud entry must fail");
        assert!(err.contains("non-string"), "{err}");
    }
}
