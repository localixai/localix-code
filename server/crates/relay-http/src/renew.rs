//! `POST /v1/renew` (docs/RELAY.md, "Pages"): a page's sockets end at the `exp` of the token their
//! ticket was issued for, and a page holds no link to renew on, so Localix Code's session service
//! asks for the page with the pages' bearer: `{"device":"<id>"}` moves the deadline of every
//! socket that device opened to this token's `exp`, answered `{"exp"}`. A device with no socket
//! open is answered alike, with nothing moved; a device's own token is `401`. A token of a grant
//! (`gid`) other than the one the device's sockets were opened under is `403 {"error":"grant"}`.

use crate::bearer::admit_either;
use crate::log::json;
use crate::ops::Refused;
use crate::relay::Relay;
use crate::upgrade::status;
use axum::body::{Body, to_bytes};
use axum::http::{Request, Response, StatusCode};
use relay_wire::{TICKET_ASK_MOST, log_error_json, read_renew_ask, renew_json};
use std::sync::Arc;

/// `POST /v1/renew`.
pub(crate) async fn renew(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let (admitted, page) = match admit_either(&relay, "renew", req.headers()).await {
        Ok(admitted) => admitted,
        Err(turned) => return turned.answer(),
    };
    if !page {
        return status(StatusCode::UNAUTHORIZED);
    }
    let Ok(body) = to_bytes(req.into_body(), TICKET_ASK_MOST).await else {
        return status(StatusCode::BAD_REQUEST);
    };
    let Some(device) = read_renew_ask(&body) else {
        return status(StatusCode::BAD_REQUEST);
    };
    match relay.renew(&admitted, &device) {
        Ok(exp) => json(StatusCode::OK, renew_json(exp)),
        Err(Refused::Status(403)) => json(StatusCode::FORBIDDEN, log_error_json("grant")),
        Err(refused) => refused.answer(),
    }
}
