//! The HTTP half of a WebSocket's admission (docs/RELAY.md, "Admission"): a WebSocket request that
//! offers `localix-relay.v1`, or `426`; a bearer access token the gate admits, or `401` (`503`
//! while the issuer's keys are not known yet); a place among the open sockets and a relay that is
//! serving, or `503`. A page's socket carries a ticket in its address instead of a bearer
//! (docs/RELAY.md, "Pages"): taken out at once, `401` when unknown, used or expired, `403` when
//! for another purpose, machine or origin. A guest's socket carries neither (docs/RELAY.md,
//! "Guests"). What passes is answered `101` with the subprotocol, and the socket is taken over by
//! the endpoint's task, which starts with the proof (a guest's with its route).

use crate::relay::{Phase, Relay};
use crate::socket::Ws;
use crate::trail;
use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, Request, Response, StatusCode, header};
use hyper::upgrade::OnUpgrade;
use hyper_util::rt::TokioIo;
use relay_application::Admitted;
use relay_domain::{Purpose, Refusal, TicketRefusal};
use relay_wire::{SUBPROTOCOL, bearer, offers_subprotocol, read_ticket};
use std::future::Future;
use std::sync::Arc;
use tokio::sync::OwnedSemaphorePermit;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;
use tokio_tungstenite::tungstenite::protocol::{Role, WebSocketConfig};

/// A WebSocket request that passed the HTTP half, with what admitted it: a token's or a ticket's
/// `Admitted`, or nothing for a guest (`guest.rs`).
pub(crate) struct Accepted<A = Admitted> {
    pub(crate) admitted: A,
    permit: OwnedSemaphorePermit,
    on: OnUpgrade,
    accept: String,
}

/// Why a request is turned away before an upgrade.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Turned {
    /// Not a WebSocket request offering the subprotocol: `426`.
    Upgrade,
    /// The relay cannot take it now: `503`.
    Unavailable,
    /// No token, or one refused: `401` with this challenge.
    Unauthorized(&'static str),
    /// A ticket for another purpose, machine or origin, or a page's token where only a device
    /// writes: `403`.
    Forbidden,
}

/// How a WebSocket request is admitted: by its bearer, or, a page's, by a ticket for this purpose.
#[derive(Clone, Debug)]
pub(crate) enum Admission {
    /// A device's bearer token.
    Bearer,
    /// A page's ticket, `?ticket=…`, for this purpose.
    Ticket(Purpose),
}

impl Turned {
    /// The answer.
    pub(crate) fn answer(self) -> Response<Body> {
        match self {
            Self::Upgrade => upgrade_required(),
            Self::Unavailable => status(StatusCode::SERVICE_UNAVAILABLE),
            Self::Unauthorized(value) => challenge(value),
            Self::Forbidden => status(StatusCode::FORBIDDEN),
        }
    }
}

/// Checks `req`, admitted as `how`, and takes its upgrade, or why it is turned away.
pub(crate) async fn accept(
    relay: &Relay,
    req: &mut Request<Body>,
    how: Admission,
) -> Result<Accepted, Turned> {
    let Some(key) = websocket_key(req.headers()).map(String::from) else {
        relay.metrics.refused("subprotocol");
        return Err(Turned::Upgrade);
    };
    if *relay.phase.borrow() != Phase::Serving {
        relay.metrics.refused("unavailable");
        return Err(Turned::Unavailable);
    }
    let admitted = match how {
        Admission::Bearer => admit(relay, req.headers()).await?,
        Admission::Ticket(purpose) => redeem(relay, req, &purpose)?,
    };
    take(relay, req, &key, admitted)
}

/// Checks a guest's `req` (docs/RELAY.md, "Guests"): a WebSocket offering the subprotocol, while
/// the relay serves and has a place; no token, ticket or proof.
pub(crate) fn accept_guest(relay: &Relay, req: &mut Request<Body>) -> Result<Accepted<()>, Turned> {
    let Some(key) = websocket_key(req.headers()).map(String::from) else {
        relay.metrics.refused("subprotocol");
        return Err(Turned::Upgrade);
    };
    if *relay.phase.borrow() != Phase::Serving {
        relay.metrics.refused("unavailable");
        return Err(Turned::Unavailable);
    }
    take(relay, req, &key, ())
}

/// A place among the open sockets and the request's upgrade, for a request `admitted`.
fn take<A>(
    relay: &Relay,
    req: &mut Request<Body>,
    key: &str,
    admitted: A,
) -> Result<Accepted<A>, Turned> {
    let Ok(permit) = Arc::clone(&relay.open).try_acquire_owned() else {
        relay.metrics.refused("unavailable");
        return Err(Turned::Unavailable);
    };
    let Some(on) = req.extensions_mut().remove::<OnUpgrade>() else {
        return Err(Turned::Upgrade);
    };
    Ok(Accepted {
        admitted,
        permit,
        on,
        accept: derive_accept_key(key.as_bytes()),
    })
}

/// The page a ticket in the request's address was issued for, spent whatever comes of it.
fn redeem(relay: &Relay, req: &Request<Body>, purpose: &Purpose) -> Result<Admitted, Turned> {
    let ticket = req.uri().query().and_then(read_ticket);
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok());
    let redeemed = ticket.map(|t| relay.pages.redeem(&t, purpose, origin));
    match redeemed {
        Some(Ok(admitted)) => Ok(admitted),
        Some(Err(TicketRefusal::Mismatch)) => {
            relay.metrics.refused("ticket");
            Err(Turned::Forbidden)
        }
        Some(Err(TicketRefusal::Unknown)) | None => {
            relay.metrics.refused("ticket");
            Err(Turned::Unauthorized("Ticket"))
        }
    }
}

/// The request's bearer token, when it has one.
fn token_of(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(bearer)
}

/// The account of the request's bearer token, a device's, or the answer that refuses it.
pub(crate) async fn admit(relay: &Relay, headers: &HeaderMap) -> Result<Admitted, Turned> {
    let refusal = match token_of(headers) {
        Some(token) => match relay.gate.admit(token).await {
            Ok(admitted) => return Ok(admitted),
            Err(refusal) => refusal,
        },
        None => Refusal::NoToken,
    };
    Err(turned(relay, refusal))
}

/// The account of the request's bearer token, a device's or a page's (`true`), or the answer that
/// refuses it.
pub(crate) async fn admit_either(
    relay: &Relay,
    headers: &HeaderMap,
) -> Result<(Admitted, bool), Turned> {
    let Some(token) = token_of(headers) else {
        return Err(turned(relay, Refusal::NoToken));
    };
    let refusal = match relay.gate.admit(token).await {
        Ok(admitted) => return Ok((admitted, false)),
        Err(Refusal::OtherClient) => match relay.gate.admit_page(token).await {
            Ok(admitted) => {
                let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
                if origin.is_some_and(|o| !relay.pages.serves_for(&admitted.client, o)) {
                    relay.metrics.refused("origin");
                    return Err(Turned::Forbidden);
                }
                return Ok((admitted, true));
            }
            Err(refusal) => refusal,
        },
        Err(refusal) => refusal,
    };
    Err(turned(relay, refusal))
}

/// The answer to a refused token, counted and logged by its reason.
fn turned(relay: &Relay, refusal: Refusal) -> Turned {
    relay.metrics.refused(refusal.label());
    trail::refused(refusal.label());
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

/// Answers `101` and hands the socket, with its place among the open ones, to `serve`.
pub(crate) fn switch<A, F, S>(relay: &Relay, accepted: Accepted<A>, serve: S) -> Response<Body>
where
    A: Send + 'static,
    S: FnOnce(Ws, A) -> F + Send + 'static,
    F: Future<Output = ()> + Send + 'static,
{
    let frame = relay.settings.max_frame;
    let config = WebSocketConfig::default()
        .max_message_size(Some(frame))
        .max_frame_size(Some(frame));
    let Accepted {
        admitted,
        permit,
        on,
        accept,
    } = accepted;
    tokio::spawn(async move {
        let Ok(upgraded) = on.await else { return };
        let ws =
            WebSocketStream::from_raw_socket(TokioIo::new(upgraded), Role::Server, Some(config))
                .await;
        serve(ws, admitted).await;
        drop(permit);
    });
    let mut response = status(StatusCode::SWITCHING_PROTOCOLS);
    let h = response.headers_mut();
    h.insert(header::CONNECTION, HeaderValue::from_static("Upgrade"));
    h.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
    h.insert(
        header::SEC_WEBSOCKET_PROTOCOL,
        HeaderValue::from_static(SUBPROTOCOL),
    );
    if let Ok(value) = HeaderValue::from_str(&accept) {
        h.insert(header::SEC_WEBSOCKET_ACCEPT, value);
    }
    response
}

/// The key of a WebSocket request (RFC 6455 4.2.1) that offers the relay's subprotocol.
fn websocket_key(headers: &HeaderMap) -> Option<&str> {
    let has = |name: header::HeaderName, word: &str| {
        headers
            .get_all(name)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(','))
            .any(|t| t.trim().eq_ignore_ascii_case(word))
    };
    let version = headers
        .get(header::SEC_WEBSOCKET_VERSION)
        .is_some_and(|v| v == "13");
    let offered = offers_subprotocol(
        headers
            .get_all(header::SEC_WEBSOCKET_PROTOCOL)
            .iter()
            .filter_map(|v| v.to_str().ok()),
    );
    let ok = has(header::UPGRADE, "websocket")
        && has(header::CONNECTION, "upgrade")
        && version
        && offered;
    ok.then(|| {
        headers
            .get(header::SEC_WEBSOCKET_KEY)
            .and_then(|v| v.to_str().ok())
    })
    .flatten()
}

/// `426`, naming what the relay speaks.
fn upgrade_required() -> Response<Body> {
    let mut response = status(StatusCode::UPGRADE_REQUIRED);
    let h = response.headers_mut();
    h.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
    h.insert(
        header::SEC_WEBSOCKET_VERSION,
        HeaderValue::from_static("13"),
    );
    h.insert(
        header::SEC_WEBSOCKET_PROTOCOL,
        HeaderValue::from_static(SUBPROTOCOL),
    );
    response
}

/// `401` with `WWW-Authenticate: <value>` (RFC 6750 3).
fn challenge(value: &'static str) -> Response<Body> {
    let mut response = status(StatusCode::UNAUTHORIZED);
    response
        .headers_mut()
        .insert(header::WWW_AUTHENTICATE, HeaderValue::from_static(value));
    response
}

/// An empty answer of `code`.
pub(crate) fn status(code: StatusCode) -> Response<Body> {
    let mut response = Response::new(Body::empty());
    *response.status_mut() = code;
    response
}
