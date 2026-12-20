//! `GET /ready` of `code-server`, the one readiness the Deployment probes: ready while the relay's
//! store and the session service's store answer and no restart has begun its drain.

use axum::Router;
use axum::body::Body;
use axum::http::{Response, StatusCode};
use axum::routing::get;
use relay_http::Relay;
use session_http::App;
use std::sync::Arc;

/// The router answering `GET /ready`.
pub(crate) fn router(relay: Arc<Relay>, session: Arc<App>) -> Router {
    let answer = move || {
        let (relay, session) = (Arc::clone(&relay), Arc::clone(&session));
        async move {
            let ready = relay.serving() && relay.ready().await && session.ready().await;
            let (code, text) = if ready {
                (StatusCode::OK, "ready")
            } else {
                (StatusCode::SERVICE_UNAVAILABLE, "not ready")
            };
            let mut response = Response::new(Body::from(text));
            *response.status_mut() = code;
            response
        }
    };
    Router::new().route("/ready", get(answer))
}
