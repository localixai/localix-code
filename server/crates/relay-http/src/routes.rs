//! The relay's routes (docs/RELAY.md, "Endpoints"): each WebSocket endpoint passes the HTTP half
//! of admission, then its task proves the device and serves the socket; `GET /v1/machines`,
//! `GET`/`POST /v1/log` and the account's computers (`computers.rs`) take the bearer token
//! alone. `/v1/machines` lists the machines the account's trust log holds and those that admit
//! by the account. A page's token (docs/RELAY.md, "Pages") is taken for `GET
//! /v1/machines`, `GET /v1/log`, `GET /v1/computers`, `DELETE /v1/computers/<device>`, `POST
//! /v1/ticket` and `POST /v1/renew` alone; its sockets, `/v1/connect/<device>`
//! and `/v1/enroll`, carry a ticket instead; a guest's, `/v1/pair/<nameplate>` and
//! `/v1/reach/<device>`, carry nothing (`guest.rs`). `GET /v1/ready` is `200` while the trust store answers, `503` while
//! it does not, for the orchestrator's readiness probe. An id in a path that cannot be one is
//! `404` before anything else.

use crate::admit::prove;
use crate::bearer::admit_either;
use crate::guest::{self, Asked};
use crate::held::HeldWs;
use crate::log::json;
use crate::metrics::Endpoint;
use crate::relay::{Relay, Who};
use crate::upgrade::{Admission, accept, status, switch};
use crate::{computers, link, log, page_enroll, renew, spare, stream, ticket, trail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{Request, Response, StatusCode};
use axum::routing::{delete, get, post, put};
use relay_application::Admitted;
use relay_domain::{Close, DeviceId, Nameplate, Proven, Purpose, StreamId};
use std::future::Future;
use std::sync::Arc;

type Shared = State<Arc<Relay>>;

/// The public endpoints.
pub(crate) fn public(relay: Arc<Relay>) -> Router {
    Router::new()
        .route("/v1/ready", get(ready))
        .route("/v1/machines", get(machines))
        .route(
            "/v1/machines/self",
            put(|State(relay): Shared, req| computers::switch(relay, req)).merge(delete(
                |State(relay): Shared, req| computers::leave(relay, req),
            )),
        )
        .route(
            "/v1/computers",
            get(|State(relay): Shared, req| computers::list(relay, req)),
        )
        .route("/v1/computers/{device}", delete(forget_computer))
        .route(
            "/v1/log",
            get(|State(relay): Shared, req| log::read(relay, req))
                .merge(post(|State(relay): Shared, req| log::append(relay, req))),
        )
        .route(
            "/v1/ticket",
            post(|State(relay): Shared, req| ticket::issue(relay, req)),
        )
        .route(
            "/v1/renew",
            post(|State(relay): Shared, req| renew::renew(relay, req)),
        )
        .route("/v1/enroll", get(enroll_socket))
        .route("/v1/link", get(link_socket))
        .route("/v1/stream/{id}", get(stream_socket))
        .route("/v1/connect/{device}", get(connect_socket))
        .route("/v1/pair/{nameplate}", get(pair_socket))
        .route("/v1/reach/{device}", get(reach_socket))
        .fallback(|| async { not_found() })
        .with_state(relay)
}

/// The answer to a path that names no endpoint.
pub(crate) fn not_found() -> Response<Body> {
    status(StatusCode::NOT_FOUND)
}

async fn ready(State(relay): Shared) -> Response<Body> {
    match relay.trust.ready().await {
        Ok(()) => Response::new(Body::from("ready")),
        Err(_) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

async fn machines(State(relay): Shared, req: Request<Body>) -> Response<Body> {
    let admitted = match admit_either(&relay, "machines", req.headers()).await {
        Ok((admitted, _page)) => admitted,
        Err(turned) => return turned.answer(),
    };
    match relay.machines_of(&admitted).await {
        Ok(body) => json(StatusCode::OK, body),
        Err(refused) => refused.answer(),
    }
}

/// `DELETE /v1/computers/<device>`; an id that cannot be one is `404`.
async fn forget_computer(
    State(relay): Shared,
    Path(device): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    match DeviceId::parse(&device) {
        Some(device) => computers::forget(relay, device, req).await,
        None => status(StatusCode::NOT_FOUND),
    }
}

async fn link_socket(State(relay): Shared, req: Request<Body>) -> Response<Body> {
    socket(relay, req, (Endpoint::Link, Admission::Bearer), link::serve).await
}

/// A page's enrolment socket, by a ticket for it.
async fn enroll_socket(State(relay): Shared, req: Request<Body>) -> Response<Body> {
    let how = Admission::Ticket(Purpose::Enroll);
    socket(relay, req, (Endpoint::Enroll, how), page_enroll::serve).await
}

async fn stream_socket(
    State(relay): Shared,
    Path(id): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    if id == "spare" {
        return socket(
            relay,
            req,
            (Endpoint::Spare, Admission::Bearer),
            spare::serve,
        )
        .await;
    }
    let Some(id) = StreamId::parse(&id) else {
        return status(StatusCode::NOT_FOUND);
    };
    socket(
        relay,
        req,
        (Endpoint::Stream, Admission::Bearer),
        move |relay, ws, who: Who| stream::dialled(relay, ws, who, id),
    )
    .await
}

async fn connect_socket(
    State(relay): Shared,
    Path(device): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    let Some(machine) = DeviceId::parse(&device) else {
        return status(StatusCode::NOT_FOUND);
    };
    // A page's socket carries a ticket for this machine; a device's, its bearer.
    let ticketed = req.uri().query().is_some_and(|q| q.contains("ticket="));
    let how = if ticketed {
        Admission::Ticket(Purpose::Connect(machine.clone()))
    } else {
        Admission::Bearer
    };
    socket(
        relay,
        req,
        (Endpoint::Connect, how),
        move |relay, ws, who: Who| stream::connect(relay, ws, who, machine),
    )
    .await
}

/// A guest's socket to the machine holding an invite under `nameplate`.
async fn pair_socket(
    State(relay): Shared,
    Path(nameplate): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    match Nameplate::parse(&nameplate) {
        Some(nameplate) => guest::socket(&relay, req, Asked::Pair(nameplate)),
        None => status(StatusCode::NOT_FOUND),
    }
}

/// A guest's socket to the machine `device`.
async fn reach_socket(
    State(relay): Shared,
    Path(device): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    match DeviceId::parse(&device) {
        Some(machine) => guest::socket(&relay, req, Asked::Reach(machine)),
        None => status(StatusCode::NOT_FOUND),
    }
}

/// A WebSocket of `endpoint`, admitted as `how`: proven, then `serve`d.
async fn socket<S, F>(
    relay: Arc<Relay>,
    mut req: Request<Body>,
    (endpoint, how): (Endpoint, Admission),
    serve: S,
) -> Response<Body>
where
    S: FnOnce(Arc<Relay>, HeldWs, Who) -> F + Send + 'static,
    F: Future<Output = ()> + Send + 'static,
{
    let accepted = match accept(&relay, &mut req, (endpoint.label(), how)).await {
        Ok(accepted) => accepted,
        Err(turned) => return turned.answer(),
    };
    let task = Arc::clone(&relay);
    switch(&relay, accepted, move |ws, admitted| {
        run(task, ws, admitted, endpoint, serve)
    })
}

async fn run<S, F>(
    relay: Arc<Relay>,
    mut ws: HeldWs,
    admitted: Admitted,
    endpoint: Endpoint,
    serve: S,
) where
    S: FnOnce(Arc<Relay>, HeldWs, Who) -> F,
    F: Future<Output = ()>,
{
    ws.mark_open(Arc::clone(&relay), endpoint);
    let name = endpoint.label();
    match prove(&relay, &mut ws.ws, admitted.clone()).await {
        Ok(proven) => {
            trail::proved(name, &proven.device);
            if let Some(why) = hold_grant(&relay, &mut ws, &proven, &admitted) {
                relay.metrics.refused(why.reason());
                trail::socket_refused(name, &proven.device, why);
                return ws.close(why).await;
            }
            serve(Arc::clone(&relay), ws, Who { proven, admitted }).await;
        }
        Err(why) => {
            relay.metrics.refused("proof");
            trail::unproved(name, why);
            ws.close(why).await;
        }
    }
}

/// Holds a page's socket to the grant of its token; why it closes at once, when that grant ended
/// while it was opening (docs/RELAY.md, "Its grant").
fn hold_grant(relay: &Relay, ws: &mut HeldWs, who: &Proven, admitted: &Admitted) -> Option<Close> {
    if !relay.gate.is_page_client(&admitted.client) {
        return None;
    }
    let digest = admitted
        .grant
        .as_deref()
        .map(|g| relay.gate.sha256(g.as_bytes()));
    let held = (admitted.exp, digest);
    ws.hold_grant(relay.fates.granted(&who.account, &who.device, held))
}
