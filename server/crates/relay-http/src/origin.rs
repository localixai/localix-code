//! A page's origin (docs/RELAY.md, "Pages"): the relay answers a request that names an `Origin`
//! only when it serves that origin. A plain request, a preflight or an upgrade from another is
//! `403`; one from a served origin is answered with that origin named (never `*`), and a preflight
//! is answered `204` with the methods and headers a page's requests use. A request with no
//! `Origin` (a daemon's) passes as it is.

use crate::relay::Relay;
use crate::upgrade::status;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, Request, Response, StatusCode, header};
use axum::middleware::Next;
use std::sync::Arc;

/// How long a browser may keep a preflight's answer, in seconds.
const PREFLIGHT_AGE: &str = "600";

/// Lets a request through by its origin, and names the origin in the answer.
pub(crate) async fn guard(
    State(relay): State<Arc<Relay>>,
    req: Request<Body>,
    next: Next,
) -> Response<Body> {
    let Some(origin) = req.headers().get(header::ORIGIN).cloned() else {
        return next.run(req).await;
    };
    let served = origin.to_str().is_ok_and(|o| relay.pages.serves(o));
    if !served {
        relay.metrics.refused("origin");
        return status(StatusCode::FORBIDDEN);
    }
    let preflight = req.method() == Method::OPTIONS;
    let mut response = if preflight {
        preflight_answer()
    } else {
        next.run(req).await
    };
    name(response.headers_mut(), origin);
    response
}

/// `204` with what a page's requests may carry.
fn preflight_answer() -> Response<Body> {
    let mut response = status(StatusCode::NO_CONTENT);
    let h = response.headers_mut();
    h.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, DELETE"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("authorization, content-type"),
    );
    h.insert(
        header::ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static(PREFLIGHT_AGE),
    );
    response
}

/// The served origin named in the answer, which differs by origin.
fn name(headers: &mut HeaderMap, origin: HeaderValue) {
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    // A page reads the computers' revision (docs/RELAY.md, "Computers").
    headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("revision"),
    );
    headers.append(header::VARY, HeaderValue::from_static("origin"));
}
