//! `POST /v1/ticket` (docs/RELAY.md, "Pages"): a page, with its bearer (the pages' client) and
//! from an origin the relay serves, asks a ticket to open one socket, `{"purpose":"enroll"}` or
//! `{"purpose":"connect","device":"<id>"}`, and is answered `{"ticket","expires_in"}`. A machine
//! the account's log does not hold, and that does not admit by the account, is `403`, and so is a request with no origin; a device's token
//! is `401`. A ticket is never logged.

use crate::bearer::admit_either;
use crate::log::json;
use crate::relay::Relay;
use crate::trust;
use crate::upgrade::status;
use axum::body::{Body, to_bytes};
use axum::http::{Request, Response, StatusCode, header};
use relay_application::NoTicket;
use relay_domain::{Close, Purpose};
use relay_wire::{TICKET_ASK_MOST, read_ticket_ask, ticket_json};
use std::sync::Arc;

/// `POST /v1/ticket`.
pub(crate) async fn issue(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let (admitted, page) = match admit_either(&relay, "ticket", req.headers()).await {
        Ok(admitted) => admitted,
        Err(turned) => return turned.answer(),
    };
    if !page {
        return status(StatusCode::UNAUTHORIZED);
    }
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let Some(origin) = origin else {
        return status(StatusCode::FORBIDDEN);
    };
    let Ok(body) = to_bytes(req.into_body(), TICKET_ASK_MOST).await else {
        return status(StatusCode::BAD_REQUEST);
    };
    let Some(purpose) = read_ticket_ask(&body) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if let Purpose::Connect(machine) = &purpose {
        match trust::reaches(&relay, &admitted.account, machine, None).await {
            Ok(_admission) => {}
            Err(Close::Unavailable) => return status(StatusCode::SERVICE_UNAVAILABLE),
            Err(_untrusted) => return status(StatusCode::FORBIDDEN),
        }
    }
    let now = relay.gate.unix_now();
    match relay.pages.issue(&admitted, purpose, &origin, now) {
        Ok((ticket, lives)) => json(StatusCode::OK, ticket_json(&ticket, lives)),
        Err(NoTicket::Ended) => status(StatusCode::UNAUTHORIZED),
        Err(NoTicket::Full) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}
