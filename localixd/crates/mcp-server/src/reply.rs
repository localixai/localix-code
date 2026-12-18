//! HTTP response builders for `code-mcp`: JSON replies, JSON-RPC status mapping, empty answers,
//! and `WWW-Authenticate` challenges.

use axum::body::Body;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE, WWW_AUTHENTICATE};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use localixd_mcp::RpcError;
use localixd_mcp::error::{INTERNAL_ERROR, METHOD_NOT_FOUND};
use serde_json::Value;

/// Builds a JSON response with `Cache-Control: no-store`.
pub(crate) fn json_response(status: StatusCode, body: &Value) -> Response {
    let mut response = Response::new(Body::from(body.to_string()));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// Builds an empty response with `status`.
pub(crate) fn empty(status: StatusCode) -> Response {
    let mut response = Response::new(Body::empty());
    *response.status_mut() = status;
    response
}

/// Builds a standalone JSON-RPC error response with `status`.
pub(crate) fn refusal(status: StatusCode, code: i64, message: &str) -> Response {
    json_response(status, &RpcError::new(code, message).reply(None))
}

/// Maps a modern (`2026-07-28`) JSON-RPC reply to its Streamable HTTP status code.
pub(crate) fn modern_status(reply: &Value) -> StatusCode {
    match reply
        .get("error")
        .and_then(|err| err.get("code"))
        .and_then(Value::as_i64)
    {
        None | Some(INTERNAL_ERROR) => StatusCode::OK,
        Some(METHOD_NOT_FOUND) => StatusCode::NOT_FOUND,
        Some(code) if (-32799..=-32000).contains(&code) => StatusCode::BAD_REQUEST,
        Some(_) => StatusCode::OK,
    }
}

/// Builds an empty response carrying a `WWW-Authenticate` header.
pub(crate) fn challenge(status: StatusCode, value: &str) -> Response {
    let mut response = empty(status);
    if let Ok(header) = HeaderValue::from_str(value) {
        response.headers_mut().insert(WWW_AUTHENTICATE, header);
    }
    response
}
