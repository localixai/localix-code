//! `GET /v1/log?after=<seq>` and `POST /v1/log` (docs/RELAY.md, "Trust log"), each with the
//! bearer token alone, like `/v1/machines`: the log of the token's account read in pages, and an
//! entry taken by the log's rules (`201 {"seq","head"}`), refused (`400 {"error"}`), or stale
//! (`409 {"seq","head"}`, the tip it missed). `503` while the store cannot be reached. Every link
//! of the account is told the new tip. A page may read the log; it writes nothing (`403`): its
//! entry is written by the device that approves it. An entry naming a request (`rid`) is the add
//! that finishes it (`log_settle.rs`). Once its body is read, an entry is taken in a task of its own
//! that the closed connection does not end: were it dropped between the store's write and what
//! follows it, a removed device would keep its sockets (R15).

use crate::bearer::admit_either;
use crate::relay::Relay;
use crate::trust;
use crate::upgrade::status;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderValue, Request, Response, StatusCode, header};
use relay_application::NotTaken;
use relay_domain::{LogState, Sub};
use relay_wire::{LOG_BODY_MOST, log_error_json, log_tip_json, read_entry_body};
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
    match relay.log_page(&admitted, after).await {
        Ok(body) => json(StatusCode::OK, body),
        Err(refused) => refused.answer(),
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
    let whole = tokio::spawn(async move {
        let answer = match rid {
            Some(rid) => crate::log_settle::append(&relay, &account, &entry, &rid).await,
            None => plain(&relay, &account, &entry).await,
        };
        trust::settled(&relay, &account).await;
        answer
    });
    match whole.await {
        Ok(answer) => answer,
        Err(_panicked_or_cancelled) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// Takes `entry`, which names no request, into `account`'s log.
async fn plain(relay: &Relay, account: &Sub, entry: &[u8]) -> Response<Body> {
    match relay.trust.append(account, entry).await {
        Ok(taken) => {
            trust::taken(relay, account, &taken).await;
            created(&taken.state)
        }
        Err(why) => not_taken(why),
    }
}

/// `201` with the tip of `state`, the log an entry was just taken into.
pub(crate) fn created(state: &LogState) -> Response<Body> {
    json(StatusCode::CREATED, log_tip_json(state.seq(), state.head()))
}

/// The answer to an entry that was not taken.
pub(crate) fn not_taken(why: NotTaken) -> Response<Body> {
    let label = match why {
        NotTaken::Conflict { seq, head } => {
            return json(StatusCode::CONFLICT, log_tip_json(seq, &head));
        }
        NotTaken::Down => return status(StatusCode::SERVICE_UNAVAILABLE),
        NotTaken::Refused(refusal) => refusal.label(),
        NotTaken::Expired => "expired",
        NotTaken::Enrollment => "enrollment",
    };
    json(StatusCode::BAD_REQUEST, log_error_json(label))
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

/// `body` as JSON with `code`, never cached; a refusal's as problem details (RFC 9457).
pub(crate) fn json(code: StatusCode, body: String) -> Response<Body> {
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = code;
    let h = response.headers_mut();
    let kind = if code.is_client_error() {
        relay_wire::PROBLEM
    } else {
        "application/json"
    };
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
