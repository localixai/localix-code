//! The HTTP half of a WebSocket's admission (docs/RELAY.md, "Admission"): a WebSocket request that
//! offers `localix-relay.v2`, or `426`; a bearer access token the gate admits, or `401` (`503`
//! while the issuer's keys are not known yet; `bearer.rs`); a place among the open sockets and a relay that is
//! serving, or `503`. A page's socket carries a ticket in its address instead of a bearer
//! (docs/RELAY.md, "Pages"): taken out at once, `401` when unknown, used or expired, `403` when
//! for another purpose, machine or origin. A guest's socket carries neither (docs/RELAY.md,
//! "Guests"). What passes is answered `101` with the subprotocol, and the socket is taken over by
//! the endpoint's task, which starts with the proof (a guest's with its route).

use crate::held::HeldWs;
use crate::relay::{Phase, Relay};
use crate::trail;
use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, Request, Response, StatusCode, header};
use hyper::upgrade::OnUpgrade;
use hyper_util::rt::TokioIo;
use relay_application::Admitted;
use relay_domain::{Purpose, TicketRefusal};
use relay_wire::{SUBPROTOCOL, offers_subprotocol, read_ticket};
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
    /// A device's or MCP resource's bearer token (`/v1/connect/<device>`).
    Client,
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

/// Checks `req` of `endpoint`, admitted as `how`, and takes its upgrade, or why it is turned
/// away.
pub(crate) async fn accept(
    relay: &Relay,
    req: &mut Request<Body>,
    (endpoint, how): (&'static str, Admission),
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
        Admission::Bearer => crate::bearer::admit(relay, endpoint, req.headers()).await?,
        Admission::Client => crate::bearer::admit_client(relay, endpoint, req.headers()).await?,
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
    let endpoint = match purpose {
        Purpose::Connect(_) => "connect",
        Purpose::Enroll => "enroll",
    };
    match redeemed {
        Some(Ok(admitted)) => Ok(admitted),
        Some(Err(TicketRefusal::Mismatch)) => {
            relay.metrics.refused("ticket");
            trail::turned_away(endpoint, "ticket_mismatch");
            Err(Turned::Forbidden)
        }
        Some(Err(TicketRefusal::Unknown)) | None => {
            relay.metrics.refused("ticket");
            trail::turned_away(endpoint, "ticket_unknown");
            Err(Turned::Unauthorized("Ticket"))
        }
    }
}

/// The read buffer every socket starts with. Most sockets are idle links and spares that carry a
/// few small text frames, and the library's default (128 KiB, allocated up front) made one idle
/// link cost 107 to 146 KiB (docs/CAPACITY.md); a stream's buffer grows to the frames it carries.
const READ_BUFFER: usize = 4 * 1024;

/// Answers `101` and hands the socket, wrapped in `HeldWs` with its open permit, to `serve`.
pub(crate) fn switch<A, F, S>(relay: &Relay, accepted: Accepted<A>, serve: S) -> Response<Body>
where
    A: Send + 'static,
    S: FnOnce(HeldWs, A) -> F + Send + 'static,
    F: Future<Output = ()> + Send + 'static,
{
    let frame = relay.settings.max_frame;
    let config = WebSocketConfig::default()
        .max_message_size(Some(frame))
        .max_frame_size(Some(frame))
        .read_buffer_size(READ_BUFFER);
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
        serve(HeldWs::new(ws, permit), admitted).await;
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

/// An answer of `code`: a refusal's body is problem details (RFC 9457), and one the client may
/// try again after says when (`Retry-After`, RFC 9110 10.2.3).
pub(crate) fn status(code: StatusCode) -> Response<Body> {
    let refused = code.is_client_error() || code.is_server_error();
    let body = if refused {
        let title = code.canonical_reason().unwrap_or_default();
        Body::from(relay_wire::problem_json(code.as_u16(), title, None))
    } else {
        Body::empty()
    };
    let mut response = Response::new(body);
    *response.status_mut() = code;
    let h = response.headers_mut();
    if refused {
        h.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static(relay_wire::PROBLEM),
        );
    }
    let again = match code {
        StatusCode::SERVICE_UNAVAILABLE => Some("5"),
        StatusCode::TOO_MANY_REQUESTS => Some("1"),
        _ => None,
    };
    if let Some(seconds) = again {
        h.insert(header::RETRY_AFTER, HeaderValue::from_static(seconds));
    }
    response
}
