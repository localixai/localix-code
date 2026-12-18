//! The bearer token of a request (docs/RELAY.md, "Admission", "Pages"): a device's, or a device's
//! or a page's, admitted by the gate or refused `401` (`503` while the issuer's keys are not known
//! yet; `403` for a page's token from an origin served for another client). A refusal is counted
//! and logged with the endpoint and its reason, and, when a key the relay holds signed the token
//! (an expired one, another client's), the client it was issued to and the device whose link is
//! up under its grant (docs/RELAY.md, "What the relay sees and logs"): never the token.

use crate::relay::Relay;
use crate::trail;
use crate::upgrade::Turned;
use axum::http::{HeaderMap, header};
use relay_application::Admitted;
use relay_domain::{Refusal, Sub};
use relay_wire::bearer;

/// The request's bearer token, when it has one.
fn token_of(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(bearer)
}

/// The account of the request's bearer token on `endpoint`, a device's, or the answer that
/// refuses it.
pub(crate) async fn admit(
    relay: &Relay,
    endpoint: &'static str,
    headers: &HeaderMap,
) -> Result<Admitted, Turned> {
    let token = token_of(headers);
    let refusal = match token {
        Some(token) => match relay.gate.admit(token).await {
            Ok(admitted) => return Ok(admitted),
            Err(refusal) => refusal,
        },
        None => Refusal::NoToken,
    };
    Err(turned(relay, endpoint, token, refusal))
}

/// The account of the request's bearer token on `endpoint`, a device's or MCP resource's, or the
/// answer that refuses it.
pub(crate) async fn admit_client(
    relay: &Relay,
    endpoint: &'static str,
    headers: &HeaderMap,
) -> Result<Admitted, Turned> {
    let token = token_of(headers);
    let refusal = match token {
        Some(token) => match relay.gate.admit_client(token).await {
            Ok(admitted) => return Ok(admitted),
            Err(refusal) => refusal,
        },
        None => Refusal::NoToken,
    };
    Err(turned(relay, endpoint, token, refusal))
}

/// The account of the request's bearer token on `endpoint`, a device's or a page's (`true`), or
/// the answer that refuses it. Verifies the token's signature once.
pub(crate) async fn admit_either(
    relay: &Relay,
    endpoint: &'static str,
    headers: &HeaderMap,
) -> Result<(Admitted, bool), Turned> {
    let Some(token) = token_of(headers) else {
        return Err(turned(relay, endpoint, None, Refusal::NoToken));
    };
    admit_page_checked(
        relay,
        endpoint,
        headers,
        token,
        relay.gate.admit_either(token).await,
    )
}

/// The account of the request's bearer token on `endpoint`, a device's, page's (`true`), or MCP
/// resource's, or the answer that refuses it.
pub(crate) async fn admit_list(
    relay: &Relay,
    endpoint: &'static str,
    headers: &HeaderMap,
) -> Result<(Admitted, bool), Turned> {
    let Some(token) = token_of(headers) else {
        return Err(turned(relay, endpoint, None, Refusal::NoToken));
    };
    admit_page_checked(
        relay,
        endpoint,
        headers,
        token,
        relay.gate.admit_list(token).await,
    )
}

fn admit_page_checked(
    relay: &Relay,
    endpoint: &'static str,
    headers: &HeaderMap,
    token: &str,
    result: Result<(Admitted, bool), Refusal>,
) -> Result<(Admitted, bool), Turned> {
    match result {
        Ok((admitted, false)) => Ok((admitted, false)),
        Ok((admitted, true)) => {
            let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
            if origin.is_some_and(|o| !relay.pages.serves_for(&admitted.client, o)) {
                relay.metrics.refused("origin");
                trail::turned_away(endpoint, "origin");
                return Err(Turned::Forbidden);
            }
            Ok((admitted, true))
        }
        Err(refusal) => Err(turned(relay, endpoint, Some(token), refusal)),
    }
}

/// The answer to a refused `token`, counted and logged by its reason.
fn turned(relay: &Relay, endpoint: &'static str, token: Option<&str>, refusal: Refusal) -> Turned {
    relay.metrics.refused(refusal.label());
    let claims = token.and_then(|t| relay.gate.signed_claims(t));
    // Named from the links held in memory: a refused request never costs a read of the store.
    let device = claims.as_ref().and_then(|c| {
        let grant = c.gid.as_deref()?;
        let account = Sub::new(c.sub.as_str());
        relay.presence.device_of_grant(&account, grant)
    });
    let client = claims.as_ref().map(|c| c.client_id.as_str());
    trail::refused(endpoint, refusal.label(), client, device.as_ref());
    match refusal {
        Refusal::KeysUnavailable => Turned::Unavailable,
        Refusal::NoToken => Turned::Unauthorized("Bearer"),
        Refusal::BadToken
        | Refusal::UnknownKey
        | Refusal::Expired
        | Refusal::OtherIssuer
        | Refusal::OtherAudience
        | Refusal::OtherClient => Turned::Unauthorized("Bearer error=\"invalid_token\""),
    }
}
