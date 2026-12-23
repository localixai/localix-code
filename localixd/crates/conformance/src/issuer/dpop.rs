//! The fake issuer's check of a proof of possession (DPoP, RFC 9449), as the Localix Account
//! server checks one (its contract, section 5, "Proof of possession"): one `DPoP` header of at most
//! 2048 bytes, a compact JWS whose header says `typ: dpop+jwt`, `alg` `Ed25519` or `EdDSA` and a
//! public Ed25519 `jwk` with nothing private, signed by that key (strictly: no small-order key, no
//! malleable signature), whose claims are a `jti` of 1 to 128 characters, `htm` the request's
//! method, `htu` the issuer and the endpoint's path (no query or fragment; scheme and host in any
//! case), `iat` within 60 s of the clock, and `ath` the hash of the access token it goes with. A
//! key and `jti` are taken once. The server takes ES256 too; the daemon proves an Ed25519 key, so
//! the fake refuses any other `alg`, which also holds the daemon to the one it says it uses.

use ed25519_dalek::{Signature, VerifyingKey};
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Map, Value};
use sha2::{Digest as _, Sha256};

/// How far a proof's `iat` may be from the clock, either way, in seconds.
pub(super) const PROOF_WINDOW: u64 = 60;

/// The longest proof, in bytes.
const MAX_PROOF_BYTES: usize = 2048;

/// The longest `jti`, in characters.
const MAX_JTI: usize = 128;

/// One rule a case makes the fake hold every proof to wrongly, so the daemon's good proof breaks
/// that rule alone and its attempt is seen to end on `invalid_dpop_proof` rather than wait. The
/// fake cannot sign as the daemon, so a rule is broken on the fake's side of the check.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Break {
    /// `typ` is not `dpop+jwt`.
    Typ,
    /// `alg` is not one the fake takes.
    Alg,
    /// The `jwk` holds a private part.
    PrivateKey,
    /// The signature does not verify.
    Signature,
    /// `htm` is not the request's method.
    Method,
    /// `htu` is not the endpoint.
    Uri,
    /// `iat` is past the window.
    Clock,
    /// The key and `jti` were taken before.
    Replay,
    /// `ath` is not the hash of the access token it goes with.
    TokenHash,
    /// The key is not the one the grant or the token is bound to.
    OtherKey,
}

/// The request a proof came with.
#[derive(Debug, Clone, Copy)]
pub(super) struct Target<'a> {
    /// Its method.
    pub(super) method: &'a str,
    /// The issuer followed by the endpoint's path.
    pub(super) uri: &'a str,
    /// The fake's clock, seconds since the Unix epoch.
    pub(super) now: u64,
    /// The access token it presents, when it presents one.
    pub(super) token: Option<&'a str>,
}

/// A proof that checked: the thumbprint of its key (RFC 7638), and its `jti` and `iat`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Proven {
    pub(super) jkt: String,
    pub(super) jti: String,
    pub(super) iat: u64,
}

/// The proof in `header` (the `DPoP` header's one value) when it is good for `target`.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
pub(super) fn check(
    header: Option<&str>,
    target: &Target<'_>,
    broken: Option<Break>,
) -> Option<Proven> {
    let is = |rule: Break| broken == Some(rule);
    let proof = header.filter(|proof| proof.len() <= MAX_PROOF_BYTES)?;
    let mut parts = proof.split('.');
    let (head, body, signature) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    let head: Map<String, Value> = serde_json::from_slice(&decode_url(head).ok()?).ok()?;
    let claims: Map<String, Value> = serde_json::from_slice(&decode_url(body).ok()?).ok()?;
    let text = |map: &Map<String, Value>, name: &str| map.get(name)?.as_str().map(str::to_owned);
    let typ = if is(Break::Typ) {
        "dpop+jwt+other"
    } else {
        "dpop+jwt"
    };
    let alg = text(&head, "alg")?;
    if !text(&head, "typ")?.eq_ignore_ascii_case(typ)
        || !matches!(alg.as_str(), "Ed25519" | "EdDSA")
        || is(Break::Alg)
        || is(Break::PrivateKey)
    {
        return None;
    }
    let x = public_key(head.get("jwk")?.as_object()?)?;
    let signature = Signature::from_bytes(&decode_url(signature).ok()?.try_into().ok()?);
    let mut input = format!("{}.{}", proof.split('.').next()?, proof.split('.').nth(1)?);
    if is(Break::Signature) {
        input.push('x');
    }
    VerifyingKey::from_bytes(&x)
        .ok()?
        .verify_strict(input.as_bytes(), &signature)
        .ok()?;
    let (jti, htm, htu) = (
        text(&claims, "jti")?,
        text(&claims, "htm")?,
        text(&claims, "htu")?,
    );
    let iat = claims.get("iat")?.as_u64()?;
    let ath = match claims.get("ath") {
        None => None,
        Some(value) => Some(value.as_str()?.to_owned()),
    };
    let now = target.now
        + if is(Break::Clock) {
            2 * PROOF_WINDOW
        } else {
            0
        };
    let uri = if is(Break::Uri) {
        format!("{}/elsewhere", target.uri)
    } else {
        target.uri.to_owned()
    };
    let salt = if is(Break::TokenHash) { "x" } else { "" };
    let fits = (1..=MAX_JTI).contains(&jti.chars().count())
        && htm == target.method
        && !is(Break::Method)
        && same_uri(&htu, &uri)
        && iat.abs_diff(now) <= PROOF_WINDOW
        && target
            .token
            .is_none_or(|token| ath.as_deref() == Some(&token_hash(&format!("{token}{salt}"))));
    fits.then(|| Proven {
        jkt: thumbprint(&x),
        jti,
        iat,
    })
}

/// The Ed25519 public key `jwk` holds when it is one and holds nothing private.
fn public_key(jwk: &Map<String, Value>) -> Option<[u8; 32]> {
    let member = |name: &str| jwk.get(name).and_then(Value::as_str);
    if jwk.contains_key("d") || member("kty") != Some("OKP") || member("crv") != Some("Ed25519") {
        return None;
    }
    decode_url(member("x")?).ok()?.try_into().ok()
}

/// The JWK SHA-256 thumbprint of the Ed25519 key `x` (RFC 7638), base64url.
pub(super) fn thumbprint(x: &[u8; 32]) -> String {
    let canonical = format!(r#"{{"crv":"Ed25519","kty":"OKP","x":"{}"}}"#, encode_url(x));
    encode_url(&Sha256::digest(canonical.as_bytes()))
}

/// The base64url SHA-256 of an access token, as `ath` carries it.
pub(super) fn token_hash(token: &str) -> String {
    encode_url(&Sha256::digest(token.as_bytes()))
}

/// Whether `a` and `b` name one URI for a proof (RFC 9449 4.3): without a query and a fragment,
/// the scheme and the host in any case, a default port as none, the path exactly.
fn same_uri(a: &str, b: &str) -> bool {
    matches!((parts(a), parts(b)), (Some(a), Some(b)) if a == b)
}

fn parts(uri: &str) -> Option<(String, String, String)> {
    let uri = uri.split(['?', '#']).next().unwrap_or_default();
    let (scheme, rest) = uri.split_once("://")?;
    let (authority, path) = rest.find('/').map_or((rest, "/"), |at| rest.split_at(at));
    let scheme = scheme.to_ascii_lowercase();
    let default = match scheme.as_str() {
        "https" => ":443",
        "http" => ":80",
        _ => "",
    };
    let authority = authority.to_ascii_lowercase();
    let host = match authority.strip_suffix(default) {
        Some(host) if !default.is_empty() => host.to_owned(),
        _ => authority,
    };
    (!host.is_empty()).then(|| (scheme, host, path.to_owned()))
}
