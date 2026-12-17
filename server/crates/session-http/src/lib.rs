//! The session service's interface (docs/SESSION.md): the endpoints under the page's origin and
//! path (`/auth/signin`, `/callback`, `/session`, `/machines`, `/log`, `/ticket`, `/keep`,
//! `/signout`, `/backchannel`, `/ready`), its two `__Host-` cookies, the same-origin check every
//! change of a page passes, JSON answers with `Cache-Control: no-store` and no CORS header, and
//! `GET /metrics` on its own listener. The use cases decide; this crate reads and answers.

mod answer;
mod cookies;
mod guard;
mod issuer_routes;
mod metrics;
mod page_routes;
mod serve;
mod signin_routes;
mod trail;

pub use serve::{connection, connection_guarded};

use axum::Router;
use axum::routing::{delete, get, post};
use metrics::Metrics;
use session_application::SessionService;
use std::sync::Arc;

/// The service as its routes share it.
pub struct App {
    pub(crate) service: SessionService,
    pub(crate) origin: String,
    pub(crate) metrics: Metrics,
}

impl App {
    /// The routes of `service` for pages of `origin`.
    #[must_use]
    pub fn new(service: SessionService, origin: &str) -> Arc<Self> {
        Arc::new(Self {
            service,
            origin: origin.to_owned(),
            metrics: Metrics::default(),
        })
    }
}

/// The public endpoints under `path` (`/auth`).
pub fn router(app: &Arc<App>, path: &str) -> Router {
    let at = |end: &str| format!("{path}{end}");
    Router::new()
        .route(&at("/signin"), get(signin_routes::signin))
        .route(&at("/callback"), get(signin_routes::callback))
        .route(&at("/session"), get(page_routes::session))
        .route(&at("/machines"), get(page_routes::machines))
        .route(&at("/computers"), get(page_routes::computers))
        .route(
            &at("/computers/{device}"),
            delete(page_routes::forget_computer),
        )
        .route(&at("/log"), get(page_routes::log))
        .route(&at("/ticket"), post(page_routes::ticket))
        .route(&at("/keep"), post(page_routes::keep))
        .route(&at("/signout"), post(page_routes::signout))
        .route(&at("/backchannel"), post(issuer_routes::backchannel))
        .route(&at("/ready"), get(issuer_routes::ready))
        .fallback(answer::not_found)
        .with_state(Arc::clone(app))
}

/// `GET /metrics`.
pub fn metrics_router(app: &Arc<App>) -> Router {
    Router::new()
        .route("/metrics", get(metrics::render))
        .with_state(Arc::clone(app))
}
