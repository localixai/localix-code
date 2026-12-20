//! A JWT's claims read into the domain's types (RFC 7519): only after the adapter checked the
//! token's signature, which this module never does. `aud` is a string or an array of strings.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::{Map, Value};
use session_domain::{IdClaims, LogoutClaims};

/// The event a logout token carries (Back-Channel Logout 1.0 2.4).
const BACKCHANNEL_EVENT: &str = "http://schemas.openid.net/event/backchannel-logout";

/// The claims object of `token`, its signature unread.
fn payload(token: &str) -> Option<Map<String, Value>> {
    let mut parts = token.split('.');
    let (_, claims, _) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    let bytes = URL_SAFE_NO_PAD.decode(claims).ok()?;
    serde_json::from_slice::<Value>(&bytes)
        .ok()?
        .as_object()
        .cloned()
}

fn text(c: &Map<String, Value>, k: &str) -> Option<String> {
    c.get(k).and_then(Value::as_str).map(str::to_owned)
}

fn audience(c: &Map<String, Value>) -> Vec<String> {
    match c.get("aud") {
        Some(Value::String(one)) => vec![one.clone()],
        Some(Value::Array(many)) => many
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        Some(_) | None => Vec::new(),
    }
}

/// The ID token's claims of `token`, whose signature checked out.
#[must_use]
pub fn id_claims(token: &str) -> Option<IdClaims> {
    let c = payload(token)?;
    Some(IdClaims {
        iss: text(&c, "iss"),
        aud: audience(&c),
        azp: text(&c, "azp"),
        sub: text(&c, "sub"),
        sid: text(&c, "sid"),
        nonce: text(&c, "nonce"),
        exp: c.get("exp").and_then(Value::as_u64),
    })
}

/// The logout token's claims of `token`, whose signature checked out.
#[must_use]
pub fn logout_claims(token: &str) -> Option<LogoutClaims> {
    let c = payload(token)?;
    let event = c
        .get("events")
        .and_then(Value::as_object)
        .is_some_and(|e| e.get(BACKCHANNEL_EVENT).is_some_and(Value::is_object));
    Some(LogoutClaims {
        iss: text(&c, "iss"),
        aud: audience(&c),
        iat: c.get("iat").and_then(Value::as_u64),
        event,
        nonce: c.contains_key("nonce"),
        jti: text(&c, "jti"),
        sid: text(&c, "sid"),
        sub: text(&c, "sub"),
    })
}

/// The `exp` of an access token, read without its signature: the service only times its own
/// renewal by it, and the relay judges the token itself.
#[must_use]
pub fn payload_exp(token: &str) -> Option<u64> {
    payload(token)?.get("exp").and_then(Value::as_u64)
}

/// The `gid` (grant id) of an access token, read without its signature: the service records only
/// its SHA-256 digest so ending the session revokes only that grant's WebSockets.
#[must_use]
pub fn payload_gid(token: &str) -> Option<String> {
    text(&payload(token)?, "gid")
}

#[cfg(test)]
#[path = "jwt_tests.rs"]
mod tests;
