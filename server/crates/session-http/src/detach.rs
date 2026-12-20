//! Requests under `/auth` run to their end even when the page goes away. A refresh rotates the
//! account's refresh token at the issuer before the new one is stored; were the request's future
//! dropped between the two (a phone locked, a tab closed), the stored token would be the spent
//! one and the next refresh would end the session. So each request runs in a task of its own
//! that the closed connection does not cancel, bounded as before by the issuer's and the
//! store's own deadlines; only the long-held `GET /computers?wait=` keeps its wait cancellable,
//! and runs its token step this way first (`page_routes::computers`).

use crate::answer::unavailable;
use axum::body::Body;
use axum::extract::Request;
use axum::http::Response;
use axum::middleware::Next;

/// Runs the rest of the request in its own task, so it ends even if the client leaves.
pub(crate) async fn detached(req: Request, next: Next) -> Response<Body> {
    match tokio::spawn(next.run(req)).await {
        Ok(answer) => answer,
        Err(_panicked_or_cancelled) => unavailable(),
    }
}
