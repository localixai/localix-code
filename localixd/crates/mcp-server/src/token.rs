//! RS256 OAuth 2.1 access-token verification (RFC 9068) and Ed25519 DPoP proof verification
//! (RFC 9449): pure verification without I/O.

use ed25519_dalek::{Signature, VerifyingKey};
use localixd_contracts::wire::base64::{decode_url, encode_url};
use rsa::{BoxedUint, Pkcs1v15Sign, PublicKey};
use serde_json::{Map, Value};
use sha2::{Digest as _, Sha256};

/// Header members that would point verification away from the issuer's published JWKS.
const KEY_POINTERS: [&str; 5] = ["jku", "jwk", "x5u", "x5c", "crit"];
/// Maximum byte length of an RSA modulus/exponent (8192-bit cap, S6).
const MAX_RSA_BYTES: usize = 1024;
/// Maximum byte length of a DPoP proof header value (S6).
const MAX_DPOP_PROOF: usize = 2048;
/// Allowed clock skew around DPoP proof `iat`, in seconds.
pub(crate) const DPOP_WINDOW_SECS: u64 = 60;

/// One RSA public signing key published by the issuer's JWKS endpoint.
#[derive(Clone, Debug)]
pub(crate) struct IssuerKey {
    kid: String,
    key: PublicKey,
}

impl IssuerKey {
    /// Parses an RSA JWK entry (`kid`, base64url `n`, base64url `e`).
    #[must_use]
    pub(crate) fn from_jwk(kid: &str, n: &str, e: &str) -> Option<Self> {
        let n = rsa_uint(&decode_url(n).ok()?)?;
        let e = rsa_uint(&decode_url(e).ok()?)?;
        let key = PublicKey::new(n, e).ok()?;
        Some(Self {
            kid: kid.to_owned(),
            key,
        })
    }
}

fn rsa_uint(bytes: &[u8]) -> Option<BoxedUint> {
    let start = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
    let trimmed = bytes.get(start..)?;
    if trimmed.is_empty() || trimmed.len() > MAX_RSA_BYTES {
        return None;
    }
    Some(BoxedUint::from_be_slice_vartime(trimmed))
}

/// Expected issuer, audience, and current unix timestamp in seconds.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Expect<'a> {
    pub(crate) issuer: &'a str,
    pub(crate) audience: &'a str,
    pub(crate) now: u64,
}

/// Verified access-token claims.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Access {
    pub(crate) sub: String,
    pub(crate) client_id: String,
    pub(crate) jkt: Option<String>,
}

/// Why an access token was rejected.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fault {
    /// The `kid` is not in the currently cached JWKS: trigger one refresh.
    UnknownKey,
    /// Rejected outright.
    Refused(&'static str),
}

struct ParsedJws<'a> {
    header: Map<String, Value>,
    claims: Map<String, Value>,
    input: &'a str,
    signature: Vec<u8>,
}

impl ParsedJws<'_> {
    fn header_str(&self, name: &str) -> Option<&str> {
        self.header.get(name).and_then(Value::as_str)
    }

    fn claim_str(&self, name: &str) -> Option<&str> {
        self.claims.get(name).and_then(Value::as_str)
    }

    fn claim_u64(&self, name: &str) -> Option<u64> {
        self.claims.get(name).and_then(Value::as_u64)
    }
}

fn parse_jws(compact: &str) -> Option<ParsedJws<'_>> {
    let dot1 = compact.find('.')?;
    let rest = compact.get(dot1 + 1..)?;
    let dot2_rel = rest.find('.')?;
    let dot2 = dot1 + 1 + dot2_rel;
    let sig_part = compact.get(dot2 + 1..)?;
    if sig_part.contains('.') {
        return None;
    }
    let head_part = compact.get(..dot1)?;
    let body_part = compact.get(dot1 + 1..dot2)?;
    let input = compact.get(..dot2)?;
    let header_val: Value = serde_json::from_slice(&decode_url(head_part).ok()?).ok()?;
    let claims_val: Value = serde_json::from_slice(&decode_url(body_part).ok()?).ok()?;
    let (Value::Object(header), Value::Object(claims)) = (header_val, claims_val) else {
        return None;
    };
    let signature = decode_url(sig_part).ok()?;
    Some(ParsedJws {
        header,
        claims,
        input,
        signature,
    })
}

/// Verifies an RS256 OAuth access token against `keys` and `expect`.
pub(crate) fn verify_access(
    token: &str,
    keys: &[IssuerKey],
    expect: Expect<'_>,
) -> Result<Access, Fault> {
    let parsed = parse_jws(token).ok_or(Fault::Refused("not a JWT"))?;
    let typ = parsed.header_str("typ").unwrap_or_default();
    if !(typ.eq_ignore_ascii_case("at+jwt") || typ.eq_ignore_ascii_case("application/at+jwt")) {
        return Err(Fault::Refused("not an access token"));
    }
    if parsed.header_str("alg") != Some("RS256")
        || KEY_POINTERS.iter().any(|k| parsed.header.contains_key(*k))
    {
        return Err(Fault::Refused("not RS256 by a published key"));
    }
    let kid = parsed.header_str("kid").ok_or(Fault::Refused("no kid"))?;
    let key = keys
        .iter()
        .find(|item| item.kid == kid)
        .ok_or(Fault::UnknownKey)?;
    let digest = Sha256::digest(parsed.input.as_bytes());
    key.key
        .verify(Pkcs1v15Sign::new::<Sha256>(), &digest, &parsed.signature)
        .map_err(|_bad| Fault::Refused("bad signature"))?;
    verify_claims(&parsed, expect)
}

fn verify_claims(parsed: &ParsedJws<'_>, expect: Expect<'_>) -> Result<Access, Fault> {
    if parsed.claim_str("iss") != Some(expect.issuer) {
        return Err(Fault::Refused("another issuer"));
    }
    let for_us = match parsed.claims.get("aud") {
        Some(Value::String(one)) => one == expect.audience,
        Some(Value::Array(many)) => many.iter().any(|a| a.as_str() == Some(expect.audience)),
        _ => false,
    };
    if !for_us {
        return Err(Fault::Refused("another audience"));
    }
    let exp = parsed.claim_u64("exp").ok_or(Fault::Refused("no exp"))?;
    if exp <= expect.now {
        return Err(Fault::Refused("expired"));
    }
    let jkt = match parsed.claims.get("cnf") {
        None => None,
        Some(cnf) => Some(
            cnf.get("jkt")
                .and_then(Value::as_str)
                .ok_or(Fault::Refused("an unreadable cnf"))?
                .to_owned(),
        ),
    };
    let sub = parsed
        .claim_str("sub")
        .filter(|s| !s.is_empty())
        .ok_or(Fault::Refused("no sub"))?;
    let client_id = parsed
        .claim_str("client_id")
        .filter(|c| !c.is_empty())
        .ok_or(Fault::Refused("no client_id"))?;
    if sub == client_id {
        return Err(Fault::Refused("token has no person subject"));
    }
    Ok(Access {
        sub: sub.to_owned(),
        client_id: client_id.to_owned(),
        jkt,
    })
}

/// Verified Ed25519 DPoP proof details.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ProvedDpop {
    pub(crate) jkt: String,
    pub(crate) jti: String,
    pub(crate) iat: u64,
}

/// Verifies an Ed25519 DPoP proof for `(method, url, token, now)`.
pub(crate) fn verify_dpop(
    proof: &str,
    method: &str,
    url: &str,
    token: &str,
    now: u64,
) -> Result<ProvedDpop, &'static str> {
    if proof.len() > MAX_DPOP_PROOF {
        return Err("DPoP proof too long");
    }
    let parsed = parse_jws(proof).ok_or("DPoP proof is not a JWT")?;
    let alg = parsed.header_str("alg").unwrap_or_default();
    if parsed.header_str("typ") != Some("dpop+jwt") || !(alg == "EdDSA" || alg == "Ed25519") {
        return Err("DPoP proof must be Ed25519 dpop+jwt");
    }
    let jwk = parsed
        .header
        .get("jwk")
        .and_then(Value::as_object)
        .ok_or("DPoP proof missing jwk")?;
    let field = |name: &str| jwk.get(name).and_then(Value::as_str);
    if field("kty") != Some("OKP") || field("crv") != Some("Ed25519") || jwk.contains_key("d") {
        return Err("DPoP proof jwk must be a public Ed25519 key");
    }
    let x = field("x").ok_or("DPoP proof jwk missing x")?;
    let key = decode_url(x)
        .ok()
        .and_then(|bytes| <[u8; 32]>::try_from(bytes).ok())
        .and_then(|bytes| VerifyingKey::from_bytes(&bytes).ok())
        .ok_or("DPoP proof key unreadable")?;
    let sig_bytes = <[u8; 64]>::try_from(parsed.signature.as_slice())
        .map_err(|_bad| "DPoP proof signature unreadable")?;
    if key
        .verify_strict(parsed.input.as_bytes(), &Signature::from_bytes(&sig_bytes))
        .is_err()
    {
        return Err("DPoP proof bad signature");
    }
    if parsed.claim_str("htm") != Some(method)
        || !parsed
            .claim_str("htu")
            .is_some_and(|htu| bare_url(htu).eq_ignore_ascii_case(bare_url(url)))
    {
        return Err("DPoP proof is for another request");
    }
    let expected_ath = encode_url(&Sha256::digest(token.as_bytes()));
    if parsed.claim_str("ath") != Some(expected_ath.as_str()) {
        return Err("DPoP proof is for another token");
    }
    let iat = parsed.claim_u64("iat").ok_or("DPoP proof missing iat")?;
    if iat.abs_diff(now) > DPOP_WINDOW_SECS {
        return Err("DPoP proof outside the time window");
    }
    let jti = parsed
        .claim_str("jti")
        .filter(|j| (1..=128).contains(&j.len()))
        .ok_or("DPoP proof missing jti")?;
    let thumbprint = encode_url(&Sha256::digest(
        format!(r#"{{"crv":"Ed25519","kty":"OKP","x":"{x}"}}"#).as_bytes(),
    ));
    Ok(ProvedDpop {
        jkt: thumbprint,
        jti: jti.to_owned(),
        iat,
    })
}

fn bare_url(url: &str) -> &str {
    url.split(['?', '#']).next().unwrap_or(url)
}
