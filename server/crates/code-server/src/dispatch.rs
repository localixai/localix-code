//! Which part of the process answers a request. Under the session's path (`/auth`) the session
//! service's router, which no CORS layer wraps; everything else the relay's (its endpoints under
//! `/relay` with their CORS, and `/ready`). Each request is told the address it came from.

use axum::Router;
use axum::body::Body;
use axum::http::{Request, Response};
use hyper::body::Incoming;
use hyper_util::service::TowerToHyperService;
use relay_http::Peer;
use std::convert::Infallible;
use std::net::IpAddr;
use std::sync::Arc;

/// The two routers.
#[derive(Clone)]
pub(crate) struct Dispatch {
    pub(crate) auth_path: Arc<str>,
    pub(crate) auth: TowerToHyperService<Router>,
    pub(crate) relay_routes: TowerToHyperService<Router>,
}

impl Dispatch {
    /// The answer to `req`, which came from `from`.
    pub(crate) async fn call(
        self,
        mut req: Request<Incoming>,
        from: IpAddr,
    ) -> Result<Response<Body>, Infallible> {
        req.extensions_mut().insert(Peer(from));
        if is_auth_path(req.uri().path(), &self.auth_path) {
            hyper::service::Service::call(&self.auth, req).await
        } else {
            hyper::service::Service::call(&self.relay_routes, req).await
        }
    }
}

/// Whether `path` is the session's `auth_path` or under it by a whole segment.
pub(crate) fn is_auth_path(path: &str, auth_path: &str) -> bool {
    path == auth_path
        || path
            .strip_prefix(auth_path)
            .is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
#[path = "dispatch_tests.rs"]
mod tests;
