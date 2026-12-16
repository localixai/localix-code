//! What the issuer and the orchestrator ask: `POST /auth/backchannel` (docs/SESSION.md, "The
//! issuer's back-channel"), exempt from the page's same-origin check since the issuer is no page,
//! and `GET /auth/ready`.

use crate::answer::{counted, refusal, unavailable};
use crate::{App, trail};
use axum::Form;
use axum::body::Body;
use axum::extract::State;
use axum::extract::rejection::FormRejection;
use axum::http::{HeaderValue, Response, StatusCode, header};
use serde::Deserialize;
use std::sync::Arc;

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
pub(crate) async fn backchannel(
    State(app): State<Arc<App>>,
    form: Result<Form<LogoutForm>, FormRejection>,
) -> Response<Body> {
    let answer = match form {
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
