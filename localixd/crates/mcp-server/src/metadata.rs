//! Public discovery endpoints: RFC 9728 Protected Resource Metadata and readiness probe.

use axum::extract::State;
use axum::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use serde_json::json;

use crate::Shared;
use crate::reply::json_response;

/// Serves the RFC 9728 OAuth 2.0 Protected Resource Metadata document.
pub(crate) async fn document(State(shared): State<Shared>) -> Response {
    let mut response = json_response(
        StatusCode::OK,
        &json!({
            "resource": shared.config.resource,
            "authorization_servers": [shared.config.issuer.as_str()],
            "scopes_supported": ["openid"],
            "bearer_methods_supported": ["header"],
            "dpop_signing_alg_values_supported": ["EdDSA", "Ed25519"],
            "resource_name": "Localix Computer",
        }),
    );
    let headers = response.headers_mut();
    headers.insert(
        CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=3600"),
    );
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    response
}

/// Readiness probe (`GET /ready`).
pub(crate) async fn ready() -> Response {
    json_response(StatusCode::OK, &json!({ "ready": true }))
}
