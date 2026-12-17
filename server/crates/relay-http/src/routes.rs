//! The relay's routes (docs/RELAY.md, "Endpoints"): each WebSocket endpoint passes the HTTP half
//! of admission, then its task proves the device and serves the socket; `GET /v1/machines`,
//! `GET`/`POST /v1/log` and the account's computers (`computers.rs`) take the bearer token
//! alone. `/v1/machines` lists the machines the account's trust log holds and those that admit
//! by the account. A page's token (docs/RELAY.md, "Pages") is taken for `GET
//! /v1/machines`, `GET /v1/log` and `POST /v1/ticket` alone; its sockets, `/v1/connect/<device>`
//! and `/v1/enroll`, carry a ticket instead; a guest's, `/v1/pair/<nameplate>` and
//! `/v1/reach/<device>`, carry nothing (`guest.rs`). `GET /v1/ready` is `200` while the trust store answers, `503` while
//! it does not, for the orchestrator's readiness probe. An id in a path that cannot be one is
//! `404` before anything else.

use crate::admit::prove;
use crate::bearer::admit_either;
use crate::guest::{self, Asked};
use crate::held::HeldWs;
use crate::log::json;
use crate::metrics::ENDPOINTS;
use crate::relay::{Relay, Who};
use crate::upgrade::{Admission, accept, status, switch};
use crate::{computers, link, log, page_enroll, renew, spare, stream, ticket, trail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderValue, Request, Response, StatusCode, header};
use axum::routing::{delete, get, post, put};
use relay_application::Admitted;
use relay_domain::Admission as Admits;
use relay_domain::{DeviceId, Nameplate, Purpose, StreamId};
use relay_wire::machines_json;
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

/// `GET /metrics`.
pub(crate) fn metrics(relay: Arc<Relay>) -> Router {
    let render = |State(relay): Shared| async move {
        let mut response = Response::new(Body::from(
            relay
                .metrics
                .render(relay.presence.machine_count(), relay.watches.held()),
        ));
        let kind = HeaderValue::from_static("text/plain; version=0.0.4");
        response.headers_mut().insert(header::CONTENT_TYPE, kind);
        response
    };
    Router::new()
        .route("/metrics", get(render))
        .with_state(relay)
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
    let mut list = relay.presence.machines(&admitted.account);
    // A machine that admits by the account is listed for every token of it; the log is read only
    // for the others.
    if list.iter().any(|m| m.hello.admission() == Admits::Log) {
        let Ok(state) = relay.trust.state(&admitted.account).await else {
            return status(StatusCode::SERVICE_UNAVAILABLE);
        };
        list.retain(|m| m.hello.admission() == Admits::Account || state.trusts(&m.device));
    }
    json(StatusCode::OK, machines_json(&list))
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
    socket(relay, req, (0, Admission::Bearer), link::serve).await
}

/// A page's enrolment socket, by a ticket for it.
async fn enroll_socket(State(relay): Shared, req: Request<Body>) -> Response<Body> {
    let how = Admission::Ticket(Purpose::Enroll);
    socket(relay, req, (4, how), page_enroll::serve).await
}

async fn stream_socket(
    State(relay): Shared,
    Path(id): Path<String>,
    req: Request<Body>,
) -> Response<Body> {
    if id == "spare" {
        return socket(relay, req, (1, Admission::Bearer), spare::serve).await;
    }
    let Some(id) = StreamId::parse(&id) else {
        return status(StatusCode::NOT_FOUND);
    };
    socket(
        relay,
        req,
        (2, Admission::Bearer),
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
    socket(relay, req, (3, how), move |relay, ws, who: Who| {
        stream::connect(relay, ws, who, machine)
    })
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

/// A WebSocket of endpoint `endpoint` (an index of `ENDPOINTS`), admitted as `how`: proven, then
/// `serve`d.
async fn socket<S, F>(
    relay: Arc<Relay>,
    mut req: Request<Body>,
    (endpoint, how): (usize, Admission),
    serve: S,
) -> Response<Body>
where
    S: FnOnce(Arc<Relay>, HeldWs, Who) -> F + Send + 'static,
    F: Future<Output = ()> + Send + 'static,
{
    let name = ENDPOINTS.get(endpoint).copied().unwrap_or("?");
    let accepted = match accept(&relay, &mut req, (name, how)).await {
        Ok(accepted) => accepted,
        Err(turned) => return turned.answer(),
    };
    let task = Arc::clone(&relay);
    switch(&relay, accepted, move |ws, admitted| {
        run(task, ws, admitted, endpoint, serve)
    })
}

async fn run<S, F>(relay: Arc<Relay>, mut ws: HeldWs, admitted: Admitted, endpoint: usize, serve: S)
where
    S: FnOnce(Arc<Relay>, HeldWs, Who) -> F,
    F: Future<Output = ()>,
{
    ws.mark_open(Arc::clone(&relay), endpoint);
    let name = ENDPOINTS.get(endpoint).copied().unwrap_or("?");
    match prove(&relay, &mut ws.ws, admitted.clone()).await {
        Ok(proven) => {
            trail::proved(name, &proven.device);
            let page = relay.gate.is_page_client(&admitted.client);
            let grant = admitted.grant.as_deref().filter(|_| page);
            if let Some(g) = grant {
                let digest = relay.gate.sha256(g.as_bytes());
                let (account, device) = (&proven.account, &proven.device);
                ws.hold_grant(relay.fates.granted(account, device, (admitted.exp, digest)));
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
