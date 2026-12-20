//! What the page asks (docs/SESSION.md): who is signed in, the machines, the account's computers
//! (one taken off), the trust log, a ticket, a renewal and sign-out. `GET`s need the session's
//! cookie; a change (`POST`, `DELETE`) also passes the same-origin check first, and a refused one
//! changes nothing.

use crate::answer::{counted, json, refusal, refused, unavailable, with_cookie};
use crate::cookies::{self, Cookie};
use crate::guard::same_origin;
use crate::{App, trail};
use axum::body::{Body, to_bytes};
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderMap, HeaderValue, Response, StatusCode};
use session_application::{Listed, Refusal};
use session_domain::DeviceId;
use session_wire as wire;
use std::sync::Arc;
use std::time::Duration;
use tokio::time::timeout;

/// How long reading a page's POST body may take.
const BODY_TIMEOUT: Duration = Duration::from_secs(10);

/// `GET /auth/session`: `200` always, the cookie renewed to the time left or cleared.
pub(crate) async fn session(State(app): State<Arc<App>>, headers: HeaderMap) -> Response<Body> {
    let secret = cookies::read(&headers, cookies::SESSION);
    let answer = match app.service.view(secret.as_deref()).await {
        Ok(Some(view)) => {
            let s = app.service.settings();
            let sub = view.account.sub.as_str();
            let body = wire::session_body(
                &view.account.issuer,
                sub,
                &s.relay,
                &s.client,
                &view.profile,
            );
            let kept = Cookie::session(secret.unwrap_or_default(), view.left);
            with_cookie(json(StatusCode::OK, body), &kept)
        }
        Ok(None) if secret.is_some() => with_cookie(
            json(StatusCode::OK, wire::signed_out_body()),
            &Cookie::clear_session(),
        ),
        Ok(None) => json(StatusCode::OK, wire::signed_out_body()),
        Err(_down) => unavailable(),
    };
    counted(&app, "session", answer)
}

/// The relay's body passed as it came, or the refusal.
fn passed(answer: Result<Vec<u8>, Refusal>) -> Response<Body> {
    answer.map_or_else(refused, |body| json(StatusCode::OK, body))
}

/// `GET /auth/machines`.
pub(crate) async fn machines(State(app): State<Arc<App>>, headers: HeaderMap) -> Response<Body> {
    let secret = cookies::read(&headers, cookies::SESSION);
    let answer = passed(app.service.machines(secret.as_deref()).await);
    counted(&app, "machines", answer)
}

/// `GET /auth/computers`, or `?wait=<revision>` held as long as the relay holds it: the relay's
/// list and its revision (`Revision`), `304` with the revision when unchanged.
pub(crate) async fn computers(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    RawQuery(query): RawQuery,
) -> Response<Body> {
    let answer = match wire::read_wait(query.as_deref()) {
        Ok(wait) => {
            let secret = cookies::read(&headers, cookies::SESSION);
            // The token step runs to its end whatever the page does (`detach.rs`); the wait
            // that follows takes the token it left held.
            let (warm, s) = (Arc::clone(&app), secret.clone());
            let warmed = tokio::spawn(async move { warm.service.relay_ready(s.as_deref()).await });
            if let Ok(Err(refusal)) = warmed.await {
                return counted(&app, "computers", refused(refusal));
            }
            let listed = app
                .service
                .computers(secret.as_deref(), wait.as_deref())
                .await;
            listed.map_or_else(refused, listed_answer)
        }
        Err(wire::BadWait) => refusal(StatusCode::BAD_REQUEST, "malformed"),
    };
    counted(&app, "computers", answer)
}

/// The relay's list as it came with its revision, or `304` with the revision alone.
fn listed_answer(listed: Listed) -> Response<Body> {
    let mut answer = match listed.body {
        Some(body) => json(StatusCode::OK, body),
        None => json(StatusCode::NOT_MODIFIED, Vec::new()),
    };
    let value = listed.revision.and_then(|r| HeaderValue::from_str(&r).ok());
    if let Some(value) = value {
        answer.headers_mut().insert("revision", value);
    }
    answer
}

/// `DELETE /auth/computers/<device>`: a change, so the same-origin check first; `204`, `409`
/// while its link is held; an id that is not 32 hex is outside the table, `404`.
pub(crate) async fn forget_computer(
    State(app): State<Arc<App>>,
    Path(device): Path<String>,
    headers: HeaderMap,
) -> Response<Body> {
    let answer = if same_origin(&headers, &app.origin) {
        match DeviceId::parse(&device) {
            Some(device) => {
                let secret = cookies::read(&headers, cookies::SESSION);
                let forgot = app
                    .service
                    .forget_computer(secret.as_deref(), &device)
                    .await;
                forgot.map_or_else(refused, |()| json(StatusCode::NO_CONTENT, Vec::new()))
            }
            None => refusal(StatusCode::NOT_FOUND, "not_found"),
        }
    } else {
        trail::cross_site("page");
        refusal(StatusCode::FORBIDDEN, "cross_site")
    };
    counted(&app, "computers", answer)
}

/// `GET /auth/log?after=<seq>`: `after` a number (absent: 0), else `400`.
pub(crate) async fn log(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    RawQuery(query): RawQuery,
) -> Response<Body> {
    let answer = match after(query.as_deref()) {
        Some(after) => {
            let secret = cookies::read(&headers, cookies::SESSION);
            passed(app.service.log(secret.as_deref(), &after.to_string()).await)
        }
        None => refusal(StatusCode::BAD_REQUEST, "malformed"),
    };
    counted(&app, "log", answer)
}

/// The `after` of a query: 0 when absent, nothing when it is not a number or comes twice.
fn after(query: Option<&str>) -> Option<u64> {
    let mut found = None;
    for pair in query
        .unwrap_or_default()
        .split('&')
        .filter(|p| !p.is_empty())
    {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if key != "after" {
            continue;
        }
        let digits = !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit());
        if found.is_some() || !digits {
            return None;
        }
        found = Some(value.parse().ok()?);
    }
    Some(found.unwrap_or(0))
}

/// A page's `POST` body, at most 1 KiB, once the same-origin check passed; else the refusal.
async fn asked(app: &App, headers: &HeaderMap, body: Body) -> Result<Vec<u8>, Response<Body>> {
    if !same_origin(headers, &app.origin) {
        trail::cross_site("page");
        return Err(refusal(StatusCode::FORBIDDEN, "cross_site"));
    }
    let Ok(Ok(bytes)) = timeout(BODY_TIMEOUT, to_bytes(body, wire::MAX_ASK)).await else {
        return Err(refusal(StatusCode::BAD_REQUEST, "malformed"));
    };
    Ok(bytes.to_vec())
}

/// `POST /auth/ticket`.
pub(crate) async fn ticket(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    body: Body,
) -> Response<Body> {
    let answer = match asked(&app, &headers, body).await {
        Err(refused) => refused,
        Ok(bytes) => match wire::read_ticket_ask(&bytes) {
            None => refusal(StatusCode::BAD_REQUEST, "malformed"),
            Some(purpose) => {
                let secret = cookies::read(&headers, cookies::SESSION);
                match app.service.ticket(secret.as_deref(), &purpose).await {
                    Ok(t) => json(
                        StatusCode::OK,
                        wire::ticket_body(&t.ticket, &t.token_digest, t.expires_in, t.deadline),
                    ),
                    Err(r) => refused(r),
                }
            }
        },
    };
    counted(&app, "ticket", answer)
}

/// `POST /auth/keep`.
pub(crate) async fn keep(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    body: Body,
) -> Response<Body> {
    let answer = match asked(&app, &headers, body).await {
        Err(refused) => refused,
        Ok(bytes) => match wire::read_keep(&bytes) {
            None => refusal(StatusCode::BAD_REQUEST, "malformed"),
            Some(device) => {
                let secret = cookies::read(&headers, cookies::SESSION);
                match app.service.keep(secret.as_deref(), &device).await {
                    Ok(deadline) => json(StatusCode::OK, wire::keep_body(deadline)),
                    Err(r) => refused(r),
                }
            }
        },
    };
    counted(&app, "keep", answer)
}

/// `POST /auth/signout`: `204`, also with no session; the cookie cleared.
pub(crate) async fn signout(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    body: Body,
) -> Response<Body> {
    let answer = match asked(&app, &headers, body).await {
        Err(refused) => refused,
        Ok(_body) => {
            let secret = cookies::read(&headers, cookies::SESSION);
            match app.service.sign_out(secret.as_deref()).await {
                Ok(()) => with_cookie(
                    json(StatusCode::NO_CONTENT, Vec::new()),
                    &Cookie::clear_session(),
                ),
                Err(_down) => unavailable(),
            }
        }
    };
    counted(&app, "signout", answer)
}

#[cfg(test)]
mod tests {
    use super::after;

    #[test]
    fn after_is_a_number_once() {
        assert_eq!(after(None), Some(0));
        assert_eq!(after(Some("after=12")), Some(12));
        assert_eq!(after(Some("x=1&after=3")), Some(3));
        assert_eq!(after(Some("after=")), None);
        assert_eq!(after(Some("after=-1")), None);
        assert_eq!(after(Some("after=1&after=2")), None);
        assert_eq!(after(Some("after=99999999999999999999999")), None);
    }
}
