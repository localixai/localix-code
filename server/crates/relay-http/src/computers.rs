//! The account's computers over HTTP (docs/RELAY.md, "Computers"). A machine, by its own bearer
//! (a device's token; the machine is known by the grant its link opened with), says its remote
//! access was turned off or on with `PUT /v1/machines/self` (`204`; `404` with no row of its
//! grant; `400` for another body), and that it signed out with `DELETE /v1/machines/self`
//! (`204`, row or none). Any device or page of the account takes a computer off the list with
//! `DELETE /v1/computers/<device>` (`204`; `409` while its link is held) and reads the list with
//! `GET /v1/computers` (`200`, never cached), each row `online` while its link is held here.
//! `401` for a refused token and `503` while the store cannot be reached, as everywhere.

use crate::bearer::{admit, admit_either};
use crate::log::json;
use crate::relay::Relay;
use crate::upgrade::status;
use axum::body::{Body, to_bytes};
use axum::http::{Request, Response, StatusCode};
use relay_domain::DeviceId;
use relay_wire::{REMOTE_MOST, computers_json, read_remote};
use std::sync::Arc;

/// `PUT /v1/machines/self`.
pub(crate) async fn switch(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let admitted = match admit(&relay, "machines/self", req.headers()).await {
        Ok(admitted) => admitted,
        Err(turned) => return turned.answer(),
    };
    let Ok(body) = to_bytes(req.into_body(), REMOTE_MOST).await else {
        return status(StatusCode::BAD_REQUEST);
    };
    let Some(remote) = read_remote(&body) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let grant = admitted.grant.as_deref();
    match relay
        .computers
        .switch(&admitted.account, grant, remote)
        .await
    {
        Ok(true) => status(StatusCode::NO_CONTENT),
        Ok(false) => status(StatusCode::NOT_FOUND),
        Err(_down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// `DELETE /v1/machines/self`.
pub(crate) async fn leave(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let admitted = match admit(&relay, "machines/self", req.headers()).await {
        Ok(admitted) => admitted,
        Err(turned) => return turned.answer(),
    };
    let grant = admitted.grant.as_deref();
    match relay.computers.forget_self(&admitted.account, grant).await {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(_down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// `DELETE /v1/computers/<device>`.
pub(crate) async fn forget(
    relay: Arc<Relay>,
    device: DeviceId,
    req: Request<Body>,
) -> Response<Body> {
    let account = match admit_either(&relay, "computers", req.headers()).await {
        Ok((admitted, _page)) => admitted.account,
        Err(turned) => return turned.answer(),
    };
    if relay.presence.admission_of(&account, &device).is_some() {
        return status(StatusCode::CONFLICT);
    }
    match relay.computers.forget(&account, &device).await {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(_down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// `GET /v1/computers`.
pub(crate) async fn list(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let account = match admit_either(&relay, "computers", req.headers()).await {
        Ok((admitted, _page)) => admitted.account,
        Err(turned) => return turned.answer(),
    };
    let Ok(rows) = relay.computers.list(&account).await else {
        return status(StatusCode::SERVICE_UNAVAILABLE);
    };
    let mut on = relay.presence.machines(&account);
    let listed: Vec<_> = rows
        .into_iter()
        .map(|row| {
            let at = on.iter().position(|m| m.device == row.device);
            let view = at.map(|i| on.swap_remove(i));
            (row, view)
        })
        .collect();
    json(StatusCode::OK, computers_json(&listed))
}
