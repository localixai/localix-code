//! What the issuer and the orchestrator ask: `POST /auth/backchannel` (docs/SESSION.md, "The
//! issuer's back-channel"), exempt from the page's same-origin check since the issuer is no page,
//! and `GET /auth/ready`.

use crate::answer::{counted, refusal, unavailable};
use crate::{App, trail};
use axum::Form;
use axum::body::{Body, to_bytes};
use axum::extract::{FromRequest as _, State};
use axum::http::{HeaderValue, Request, Response, StatusCode, header};
use serde::Deserialize;
use std::sync::Arc;
use std::time::Duration;
use tokio::time::timeout;

/// The largest body accepted on `POST /auth/backchannel` (16 KiB).
const BACKCHANNEL_BODY_MAX: usize = 16 * 1024;
/// How long reading the request body may take.
const BODY_TIMEOUT: Duration = Duration::from_secs(10);

/// The back-channel's form.
#[derive(Deserialize)]
pub(crate) struct LogoutForm {
    logout_token: String,
}

/// An empty answer of `status`, never cached.
fn bare(status: StatusCode, text: &'static str) -> Response<Body> {
    let mut response = Response::new(Body::from(text));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
    response
}

/// `POST /auth/backchannel`: `200` when taken, `400` otherwise; never a redirect or a cookie.
pub(crate) async fn backchannel(State(app): State<Arc<App>>, req: Request<Body>) -> Response<Body> {
    let (parts, body) = req.into_parts();
    let Ok(Ok(bytes)) = timeout(BODY_TIMEOUT, to_bytes(body, BACKCHANNEL_BODY_MAX)).await else {
        return counted(
            &app,
            "backchannel",
            refusal(StatusCode::BAD_REQUEST, "malformed"),
        );
    };
    let bounded = Request::from_parts(parts, Body::from(bytes));
    let answer = match Form::<LogoutForm>::from_request(bounded, &app).await {
        Err(_malformed) => refusal(StatusCode::BAD_REQUEST, "malformed"),
        Ok(Form(form)) => match app.service.back_channel(&form.logout_token).await {
            Ok(true) => bare(StatusCode::OK, ""),
            Ok(false) => {
                trail::logout_refused();
                refusal(StatusCode::BAD_REQUEST, "invalid_request")
            }
            Err(_down) => unavailable(),
        },
    };
    counted(&app, "backchannel", answer)
}

/// `GET /auth/ready`: `200 ready` while the store answers, `503` while not.
pub(crate) async fn ready(State(app): State<Arc<App>>) -> Response<Body> {
    if app.service.ready().await {
        bare(StatusCode::OK, "ready")
    } else {
        bare(StatusCode::SERVICE_UNAVAILABLE, "unavailable")
    }
}
