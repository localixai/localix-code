//! Streamable HTTP MCP endpoint (`POST {path}` and `OPTIONS` preflight): handles both modern
//! (`2026-07-28`) and legacy (`2025-11-25`..`2024-11-05`) MCP clients over one URL.

use std::sync::Arc;

use axum::extract::{Request as HttpRequest, State};
use axum::http::header::{
    ACCEPT, ACCESS_CONTROL_ALLOW_ORIGIN, ALLOW, CONTENT_TYPE, HOST, ORIGIN, VARY,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::Response;
use localixd_mcp::error::{INVALID_REQUEST, RpcError};
use localixd_mcp::serve::{era, meta};
use localixd_mcp::version::SUPPORTED;
use localixd_mcp::{Body, Era, Incoming, Notify, Request, Server};
use localixd_mcp_runner::DaemonTools;
use serde_json::Value;

use crate::auth::{Caller, admit};
use crate::body;
use crate::headers::{check, one};
use crate::reply::{empty, json_response, modern_status, refusal};
use crate::{Shared, log, stream};

const ALLOWED_HEADERS: &str =
    "authorization, content-type, dpop, mcp-protocol-version, mcp-method, mcp-name";

fn parse_host_name(authority: &str) -> Option<&str> {
    if authority.is_empty() {
        return None;
    }
    if let Some(rest) = authority.strip_prefix('[') {
        let (host, tail) = rest.split_once(']')?;
        if !tail.is_empty()
            && !tail
                .strip_prefix(':')
                .is_some_and(|port| !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()))
        {
            return None;
        }
        return (!host.is_empty()).then_some(host);
    }
    let (host, port) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    if host.is_empty() || host.contains(['/', '@', ' ']) {
        return None;
    }
    if let Some(port) = port
        && (port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    Some(host)
}

fn check_host(shared: &Shared, headers: &HeaderMap) -> Result<(), Box<Response>> {
    if !shared.config.bind.ip().is_loopback() {
        return Ok(());
    }
    let allowed_resource_host = shared
        .config
        .resource_origin
        .split_once("://")
        .and_then(|(_, auth)| parse_host_name(auth));
    let valid = one(headers, HOST.as_str())
        .and_then(parse_host_name)
        .is_some_and(|host| {
            host.eq_ignore_ascii_case("localhost")
                || host == "127.0.0.1"
                || host == "::1"
                || allowed_resource_host.is_some_and(|res| host.eq_ignore_ascii_case(res))
        });
    if valid {
        Ok(())
    } else {
        Err(Box::new(refusal(
            StatusCode::FORBIDDEN,
            INVALID_REQUEST,
            "Host header is not permitted for loopback binding",
        )))
    }
}

fn check_origin(
    shared: &Shared,
    headers: &HeaderMap,
) -> Result<Option<HeaderValue>, Box<Response>> {
    let Some(origin) = headers.get(ORIGIN) else {
        return Ok(None);
    };
    let allowed = origin
        .to_str()
        .is_ok_and(|val| shared.config.origins.iter().any(|item| item == val));
    if allowed {
        Ok(Some(origin.clone()))
    } else {
        Err(Box::new(refusal(
            StatusCode::FORBIDDEN,
            INVALID_REQUEST,
            "this Origin may not call the endpoint",
        )))
    }
}

fn with_cors(mut response: Response, origin: Option<HeaderValue>) -> Response {
    if let Some(origin) = origin {
        let headers = response.headers_mut();
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(VARY, HeaderValue::from_static("origin"));
        headers.insert(
            "access-control-expose-headers",
            HeaderValue::from_static("www-authenticate"),
        );
    }
    response
}

/// Handles `OPTIONS` CORS preflight and rejects non-`POST` methods with `405 Allow: POST, OPTIONS`.
pub(crate) async fn not_allowed(
    State(shared): State<Shared>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if let Err(refused) = check_host(&shared, &headers) {
        return *refused;
    }
    let mut response = empty(StatusCode::METHOD_NOT_ALLOWED);
    response
        .headers_mut()
        .insert(ALLOW, HeaderValue::from_static("POST, OPTIONS"));
    if method != Method::OPTIONS {
        return response;
    }
    match check_origin(&shared, &headers) {
        Ok(Some(origin)) => {
            let mut preflight = with_cors(empty(StatusCode::NO_CONTENT), Some(origin));
            let headers = preflight.headers_mut();
            headers.insert(
                "access-control-allow-methods",
                HeaderValue::from_static("POST"),
            );
            headers.insert(
                "access-control-allow-headers",
                HeaderValue::from_static(ALLOWED_HEADERS),
            );
            headers.insert("access-control-max-age", HeaderValue::from_static("600"));
            preflight
        }
        Ok(None) => response,
        Err(refused) => *refused,
    }
}

/// Handles one MCP JSON-RPC `POST` request. Its `Host`, `Origin` and token are checked on the
/// headers; the body is read only for a caller let in.
pub(crate) async fn post(
    State(shared): State<Shared>,
    headers: HeaderMap,
    request: HttpRequest,
) -> Response {
    if let Err(refused) = check_host(&shared, &headers) {
        return *refused;
    }
    let origin = match check_origin(&shared, &headers) {
        Ok(origin) => origin,
        Err(refused) => return *refused,
    };
    let response = match admit(&shared, &headers, "POST").await {
        Ok(caller) => match body::read(request, body::BODY_WITHIN).await {
            Ok(body) => handle_message(&shared, &headers, &body, caller).await,
            Err(refused) => *refused,
        },
        Err(refused) => *refused,
    };
    with_cors(response, origin)
}

fn accepts_stream(headers: &HeaderMap) -> bool {
    headers
        .get_all(ACCEPT)
        .iter()
        .any(|val| val.to_str().is_ok_and(|s| s.contains("text/event-stream")))
}

fn wants_stream(request: &Request) -> bool {
    let has_progress = meta(&request.params).is_some_and(|m| m.contains_key("progressToken"));
    request.method == "subscriptions/listen" || (request.method == "tools/call" && has_progress)
}

fn transport_fault(headers: &HeaderMap, request: &Request, request_era: Era) -> Option<RpcError> {
    let version = one(headers, "mcp-protocol-version");
    if let Some(unknown) = version.filter(|v| !SUPPORTED.contains(v)) {
        return Some(RpcError::unsupported_version(unknown));
    }
    match request_era {
        Era::Modern => check(headers, request).err(),
        Era::Legacy => None,
    }
}

fn is_json_content_type(headers: &HeaderMap) -> bool {
    one(headers, CONTENT_TYPE.as_str()).is_some_and(|raw| {
        raw.split(';')
            .next()
            .is_some_and(|mime| mime.trim().eq_ignore_ascii_case("application/json"))
    })
}

async fn handle_message(
    shared: &Shared,
    headers: &HeaderMap,
    body: &[u8],
    caller: Caller,
) -> Response {
    if !is_json_content_type(headers) {
        return refusal(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            INVALID_REQUEST,
            "the body must be application/json",
        );
    }
    let request = match localixd_mcp::read(body) {
        Ok(Incoming::Request(request)) => request,
        Ok(Incoming::Notification { .. }) => return empty(StatusCode::ACCEPTED),
        Err(unreadable) => return json_response(StatusCode::BAD_REQUEST, &unreadable.reply()),
    };
    let request_era = era(&request, one(headers, "mcp-protocol-version"));
    if let Some(fault) = transport_fault(headers, &request, request_era) {
        return json_response(StatusCode::BAD_REQUEST, &fault.reply(Some(&request.id)));
    }
    let target = request
        .params
        .get("name")
        .or_else(|| request.params.get("uri"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    log(&format!("{} {} {target}", caller.account, request.method));
    if wants_stream(&request) && accepts_stream(headers) {
        return stream::response(Arc::clone(shared), request, request_era, caller);
    }
    if request.method == "subscriptions/listen" {
        return refusal(
            StatusCode::NOT_ACCEPTABLE,
            INVALID_REQUEST,
            "a subscription needs Accept: text/event-stream",
        );
    }
    let reply = if request.method == "tools/call" && accepts_stream(headers) {
        let patience = shared.config.patience;
        match stream::patient(Arc::clone(shared), request, request_era, caller, patience).await {
            Ok(reply) => Body::Reply(reply),
            Err(sse) => return *sse,
        }
    } else {
        answer(shared, request, request_era, &caller, &|_note: Value| {}).await
    };
    let status = match (request_era, &reply) {
        (Era::Modern, Body::Reply(reply)) => modern_status(reply),
        (Era::Modern | Era::Legacy, _) => StatusCode::OK,
    };
    match reply {
        Body::Reply(reply) | Body::Listen(reply) => json_response(status, &reply),
    }
}

/// Evaluates `request` for `caller` against the account's relay computer pool.
pub(crate) async fn answer(
    shared: &Shared,
    request: Request,
    request_era: Era,
    caller: &Caller,
    notify: &Notify<'_>,
) -> Body {
    let pool = shared
        .pools
        .for_request(&caller.account, &caller.token)
        .await;
    let tools = DaemonTools::new(pool, shared.config.tools, true);
    let server = Server {
        info: &shared.info,
        tools: &tools,
        resources: &tools,
    };
    server.answer(request, request_era, notify).await
}
