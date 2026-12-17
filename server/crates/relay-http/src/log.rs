//! `GET /v1/log?after=<seq>` and `POST /v1/log` (docs/RELAY.md, "Trust log"), each with the
//! bearer token alone, like `/v1/machines`: the log of the token's account read in pages, and an
//! entry taken by the log's rules (`201 {"seq","head"}`), refused (`400 {"error"}`), or stale
//! (`409 {"seq","head"}`, the tip it missed). `503` while the store cannot be reached. Every link
//! of the account is told the new tip. A page may read the log; it writes nothing (`403`): its
//! entry is written by the device that approves it. An entry naming a request (`rid`) is the add
//! that finishes it (`log_settle.rs`).

use crate::bearer::admit_either;
use crate::relay::Relay;
use crate::trust;
use crate::upgrade::status;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderValue, Request, Response, StatusCode, header};
use relay_application::NotTaken;
use relay_wire::{LOG_BODY_MOST, log_error_json, log_page_json, log_tip_json, read_entry_body};
use std::sync::Arc;

/// `GET /v1/log`.
pub(crate) async fn read(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let admitted = match admit_either(&relay, "log", req.headers()).await {
        Ok((admitted, _page)) => admitted,
        Err(turned) => return turned.answer(),
    };
    let Some(after) = after(req.uri().query()) else {
        return json(StatusCode::BAD_REQUEST, log_error_json("malformed"));
    };
    match relay.trust.page(&admitted.account, after).await {
        Ok(page) => json(
            StatusCode::OK,
            log_page_json(&page.state, &page.entries, page.more),
        ),
        Err(_down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// `POST /v1/log`.
pub(crate) async fn append(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let admitted = match admit_either(&relay, "log", req.headers()).await {
        Ok((_page, true)) => return status(StatusCode::FORBIDDEN),
        Ok((admitted, false)) => admitted,
        Err(turned) => return turned.answer(),
    };
    let Ok(body) = to_bytes(req.into_body(), LOG_BODY_MOST).await else {
        return json(StatusCode::BAD_REQUEST, log_error_json("malformed"));
    };
    let Some((entry, rid)) = read_entry_body(&body) else {
        return json(StatusCode::BAD_REQUEST, log_error_json("malformed"));
    };
    let account = admitted.account;
    if let Some(rid) = rid {
        return crate::log_settle::append(&relay, &account, &entry, &rid).await;
    }
    match relay.trust.append(&account, &entry).await {
        Ok(taken) => {
            trust::taken(&relay, &account, &taken).await;
            let tip = log_tip_json(taken.state.seq(), taken.state.head());
            json(StatusCode::CREATED, tip)
        }
        Err(NotTaken::Conflict { seq, head }) => {
            json(StatusCode::CONFLICT, log_tip_json(seq, &head))
        }
        Err(NotTaken::Refused(refusal)) => {
            json(StatusCode::BAD_REQUEST, log_error_json(refusal.label()))
        }
        Err(NotTaken::Expired) => json(StatusCode::BAD_REQUEST, log_error_json("expired")),
        Err(NotTaken::Enrollment) => json(StatusCode::BAD_REQUEST, log_error_json("enrollment")),
        Err(NotTaken::Down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// The `after` of a query: 0 when absent, nothing when it is not a number.
fn after(query: Option<&str>) -> Option<u64> {
    let mut after = 0;
    for pair in query
        .unwrap_or_default()
        .split('&')
        .filter(|p| !p.is_empty())
    {
        if let Some(value) = pair.strip_prefix("after=") {
            after = value.parse().ok()?;
        }
    }
    Some(after)
}

/// `body` as JSON with `code`, never cached.
pub(crate) fn json(code: StatusCode, body: String) -> Response<Body> {
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = code;
    let h = response.headers_mut();
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
