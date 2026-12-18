//! The account's computers over HTTP (docs/RELAY.md, "Computers"). A machine, by its own bearer
//! (a device's token; the machine is known by the grant its link opened with), says its remote
//! access was turned off or on with `PUT /v1/machines/self` (`204`; `404` with no row of its
//! grant; `400` for another body), and that it signed out with `DELETE /v1/machines/self`
//! (`204`, row or none). Any device or page of the account takes a computer off the list with
//! `DELETE /v1/computers/<device>` (`204`; `409` while its link is held) and reads the list with
//! `GET /v1/computers` (`200`, never cached, its revision in `Revision`), each row `online` while
//! its link is held here; with `?wait=<revision>` the request is held until the list changes
//! (`watches.rs`), and each change made here wakes the account's held requests.
//! `401` for a refused token and `503` while the store cannot be reached, as everywhere.

use crate::bearer::{admit, admit_either, admit_list};
use crate::log::json;
use crate::relay::Relay;
use crate::socket::until;
use crate::upgrade::status;
use crate::watches::{Holder, revision};
use axum::body::{Body, to_bytes};
use axum::http::{HeaderValue, Request, Response, StatusCode, header};
use relay_application::StoreDown;
use relay_domain::{DeviceId, Moment, Span, Sub};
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
        Ok(true) => {
            relay.watches.changed(&admitted.account);
            status(StatusCode::NO_CONTENT)
        }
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
        Ok(()) => {
            relay.watches.changed(&admitted.account);
            status(StatusCode::NO_CONTENT)
        }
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
        Ok(()) => {
            relay.watches.changed(&account);
            status(StatusCode::NO_CONTENT)
        }
        Err(_down) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// The header that carries the list's revision.
pub(crate) const REVISION: &str = "revision";

/// `GET /v1/computers`, or `GET /v1/computers?wait=<revision>`: answered at once when the list's
/// revision is another, else held until it changes (`200`) or the bound or the token's end
/// passes (`304`); `429` past the account's held requests, `400` for a `wait` that cannot be one.
pub(crate) async fn list(relay: Arc<Relay>, req: Request<Body>) -> Response<Body> {
    let admitted = match admit_list(&relay, "computers", req.headers()).await {
        Ok((admitted, _page)) => admitted,
        Err(turned) => return turned.answer(),
    };
    let account = &admitted.account;
    let wait = match wait_of(req.uri().query()) {
        Ok(None) => return answered(listed(&relay, account).await),
        Ok(Some(wait)) => wait,
        Err(()) => return status(StatusCode::BAD_REQUEST),
    };
    let Some(mut holder) = relay.watches.hold(account) else {
        relay.metrics.refused("computers_held");
        return status(StatusCode::TOO_MANY_REQUESTS);
    };
    let left = admitted.exp.saturating_sub(relay.clock.now().secs());
    let most = relay.wait.millis().min(left.saturating_mul(1000));
    let deadline = relay.ticks.now().after(Span::from_millis(most));
    held(&relay, account, &wait, (&mut holder, deadline)).await
}

/// The list once its revision is other than `wait`, or `304` when nothing changed by `deadline`:
/// read again on each wake of `holder`, never on a timer.
async fn held(
    relay: &Relay,
    account: &Sub,
    wait: &str,
    (holder, deadline): (&mut Holder, Moment),
) -> Response<Body> {
    loop {
        let (body, revision) = match listed(relay, account).await {
            Ok(listed) => listed,
            Err(StoreDown) => return status(StatusCode::SERVICE_UNAVAILABLE),
        };
        if revision != wait {
            return with_revision(json(StatusCode::OK, body), &revision);
        }
        let woken = tokio::select! {
            standing = holder.changed() => standing,
            () = until(relay.ticks.as_ref(), deadline) => false,
        };
        if !woken {
            return with_revision(status(StatusCode::NOT_MODIFIED), &revision);
        }
    }
}

/// The `wait` of a query: none when absent; a revision of 1 to 64 letters and digits.
fn wait_of(query: Option<&str>) -> Result<Option<String>, ()> {
    let mut found = None;
    for pair in query
        .unwrap_or_default()
        .split('&')
        .filter(|p| !p.is_empty())
    {
        let Some(value) = pair.strip_prefix("wait=") else {
            continue;
        };
        let word =
            (1..=64).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric());
        if found.is_some() || !word {
            return Err(());
        }
        found = Some(value.to_owned());
    }
    Ok(found)
}

/// The account's computers as `GET /v1/computers` answers them, in the order of their device
/// ids, so equal lists are equal bytes, and their revision.
async fn listed(relay: &Relay, account: &Sub) -> Result<(String, String), StoreDown> {
    let mut rows = relay.computers.list(account).await?;
    rows.sort_by(|a, b| a.device.as_str().cmp(b.device.as_str()));
    let mut on = relay.presence.machines(account);
    let listed: Vec<_> = rows
        .into_iter()
        .map(|row| {
            let at = on.iter().position(|m| m.device == row.device);
            let view = at.map(|i| on.swap_remove(i));
            (row, view)
        })
        .collect();
    let body = computers_json(&listed);
    let revision = revision(relay.gate.sha256(body.as_bytes()));
    Ok((body, revision))
}

/// The list's answer, or `503` while the store cannot be reached.
fn answered(listed: Result<(String, String), StoreDown>) -> Response<Body> {
    match listed {
        Ok((body, revision)) => with_revision(json(StatusCode::OK, body), &revision),
        Err(StoreDown) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

/// `response` naming the list's `revision`, never cached.
fn with_revision(mut response: Response<Body>, revision: &str) -> Response<Body> {
    let h = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(revision) {
        h.insert(REVISION, value);
    }
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

#[cfg(test)]
mod tests {
    use super::wait_of;

    #[test]
    fn a_wait_is_one_revision_of_letters_and_digits() {
        assert_eq!(wait_of(None), Ok(None));
        assert_eq!(wait_of(Some("x=1")), Ok(None));
        assert_eq!(wait_of(Some("wait=00ff")), Ok(Some("00ff".into())));
        assert_eq!(wait_of(Some("wait=")), Err(()));
        assert_eq!(wait_of(Some("wait=a-b")), Err(()));
        assert_eq!(wait_of(Some("wait=a&wait=b")), Err(()));
        assert_eq!(wait_of(Some(&format!("wait={}", "a".repeat(65)))), Err(()));
    }
}
