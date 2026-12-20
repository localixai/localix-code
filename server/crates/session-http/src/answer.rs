//! The answers the routes share: JSON with `Cache-Control: no-store` (no CORS header ever), a
//! refusal as `{"error":"<code>"}`, a redirect, cookies set and cleared, and each answer counted
//! by endpoint and status.

use crate::App;
use crate::cookies::Cookie;
use axum::body::Body;
use axum::http::{HeaderValue, Response, StatusCode, header};
use session_application::Refusal;
use session_wire::{PROBLEM, error_body};

/// An answer of `status` with a JSON `body`.
pub(crate) fn json(status: StatusCode, body: Vec<u8>) -> Response<Body> {
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// A refusal: `status` with problem details whose `error` is `code` (RFC 9457); one the page may
/// ask again after says when (`Retry-After`).
pub(crate) fn refusal(status: StatusCode, code: &str) -> Response<Body> {
    let title = status.canonical_reason().unwrap_or_default();
    let mut response = json(status, error_body(status.as_u16(), title, code));
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(PROBLEM));
    if status == StatusCode::SERVICE_UNAVAILABLE {
        headers.insert(header::RETRY_AFTER, HeaderValue::from_static("5"));
    }
    response
}

/// A use case's refusal as the contract answers it; signed out also clears the cookie.
pub(crate) fn refused(r: Refusal) -> Response<Body> {
    match r {
        Refusal::SignedOut => with_cookie(
            refusal(StatusCode::UNAUTHORIZED, "signed_out"),
            &Cookie::clear_session(),
        ),
        Refusal::Unavailable => unavailable(),
        Refusal::Relay => refusal(StatusCode::BAD_GATEWAY, "relay"),
        Refusal::Untrusted => refusal(StatusCode::FORBIDDEN, "untrusted"),
        Refusal::Linked => refusal(StatusCode::CONFLICT, "linked"),
    }
}

/// `503 {"error":"unavailable"}`.
pub(crate) fn unavailable() -> Response<Body> {
    refusal(StatusCode::SERVICE_UNAVAILABLE, "unavailable")
}

/// `303` to `location`.
pub(crate) fn see_other(location: &str) -> Response<Body> {
    let mut response = Response::new(Body::empty());
    *response.status_mut() = StatusCode::SEE_OTHER;
    if let Ok(value) = HeaderValue::from_str(location) {
        response.headers_mut().insert(header::LOCATION, value);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// `response` with `cookie` set or cleared.
pub(crate) fn with_cookie(mut response: Response<Body>, cookie: &Cookie) -> Response<Body> {
    if let Ok(value) = HeaderValue::from_str(&cookie.header()) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

/// `response`, counted for `endpoint`.
pub(crate) fn counted(
    app: &App,
    endpoint: &'static str,
    response: Response<Body>,
) -> Response<Body> {
    app.metrics.count(endpoint, response.status().as_u16());
    response
}

/// A path outside the table.
pub(crate) async fn not_found() -> Response<Body> {
    refusal(StatusCode::NOT_FOUND, "not_found")
}
