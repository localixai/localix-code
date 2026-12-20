//! The session service's interface (docs/SESSION.md): the endpoints under the page's origin and
//! path (`/auth/signin`, `/callback`, `/session`, `/machines`, `/log`, `/ticket`, `/keep`,
//! `/signout`, `/backchannel`, `/ready`), its two `__Host-` cookies, the same-origin check every
//! change of a page passes, JSON answers with `Cache-Control: no-store` and no CORS header, and
//! `GET /metrics` on its own listener. The use cases decide; this crate reads and answers.

mod answer;
mod cookies;
mod detach;
mod guard;
mod issuer_routes;
mod metrics;
mod page_routes;
mod signin_routes;
mod trail;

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

    /// Drops held tokens for `revoked` sessions ended by another process.
    pub fn evict(&self, revoked: &[session_application::Revoked]) {
        self.service.evict(revoked);
    }

    /// The account of the session the request's cookie names, read alone (no mark, no end):
    /// where the request belongs in a server of several processes.
    pub async fn account_of(&self, headers: &axum::http::HeaderMap) -> Option<String> {
        let secret = cookies::read(headers, cookies::SESSION);
        let sub = self.service.account_of(secret.as_deref()).await?;
        Some(sub.as_str().to_owned())
    }

    /// Whether the session store answers.
    pub async fn ready(&self) -> bool {
        self.service.ready().await
    }

    /// Renders this service's Prometheus metrics as text.
    #[must_use]
    pub fn metrics_text(&self) -> String {
        self.metrics.render()
    }
}

/// The public endpoints under `path` (`/auth`).
pub fn router(app: &Arc<App>, path: &str) -> Router {
    let at = |end: &str| format!("{path}{end}");
    // Every route but the held list runs in its own task (`detach.rs`).
    let held = Router::new().route(&at("/computers"), get(page_routes::computers));
    Router::new()
        .route(&at("/signin"), get(signin_routes::signin))
        .route(&at("/callback"), get(signin_routes::callback))
        .route(&at("/session"), get(page_routes::session))
        .route(&at("/machines"), get(page_routes::machines))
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
        .layer(axum::middleware::from_fn(detach::detached))
        .merge(held)
        .fallback(answer::not_found)
        .with_state(Arc::clone(app))
}
