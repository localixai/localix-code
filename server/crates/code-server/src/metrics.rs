//! `GET /metrics` on the loopback `metrics_bind`: both contexts' Prometheus text, the relay's
//! then the session service's.

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderValue, Response, header};
use axum::routing::get;
use relay_http::Relay;
use session_http::App;
use std::sync::Arc;

/// The router answering `GET /metrics`.
pub(crate) fn router(relay: Arc<Relay>, session: Arc<App>) -> Router {
    let render = move || {
        let (relay, session) = (Arc::clone(&relay), Arc::clone(&session));
        async move {
            let mut body = relay.metrics_text();
            body.push_str(&session.metrics_text());
            let mut response = Response::new(Body::from(body));
            let kind = HeaderValue::from_static("text/plain; version=0.0.4");
            response.headers_mut().insert(header::CONTENT_TYPE, kind);
            response
        }
    };
    Router::new().route("/metrics", get(render))
}
