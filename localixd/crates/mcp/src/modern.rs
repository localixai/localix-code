//! Requests of the modern era (`2026-07-28`): each carries its protocol version and client
//! capabilities in `_meta`, every result says its `resultType`, and lists carry caching hints.

use serde_json::{Map, Value, json};

use crate::error::{RpcError, result};
use crate::message::Request;
use crate::serve::{
    Body, CLIENT_CAPABILITIES, Notify, PROTOCOL_VERSION, SERVER_INFO, SUBSCRIPTION_ID, Server,
    call_tool, meta,
};
use crate::tool::Tool;
use crate::version::{MODERN, SUPPORTED};

/// How long a client may keep the discovery and the tool list.
const TTL_MS: u64 = 300_000;

pub(crate) async fn answer(server: &Server<'_>, request: Request, notify: &Notify<'_>) -> Body {
    let id = request.id.clone();
    let answered = match check(&request) {
        Ok(()) => route(server, request, notify).await,
        Err(error) => Err(error),
    };
    match answered {
        Ok(body) => body,
        Err(error) => Body::Reply(error.reply(Some(&id))),
    }
}

/// The per-request metadata every modern request must carry.
fn check(request: &Request) -> Result<(), RpcError> {
    let meta = meta(&request.params);
    let Some(version) = meta
        .and_then(|m| m.get(PROTOCOL_VERSION))
        .and_then(Value::as_str)
    else {
        return Err(RpcError::invalid_params(format!(
            "Invalid params: `_meta` must carry `{PROTOCOL_VERSION}`"
        )));
    };
    if version != MODERN {
        return Err(RpcError::unsupported_version(version));
    }
    if !meta
        .and_then(|m| m.get(CLIENT_CAPABILITIES))
        .is_some_and(Value::is_object)
    {
        return Err(RpcError::invalid_params(format!(
            "Invalid params: `_meta` must carry `{CLIENT_CAPABILITIES}`"
        )));
    }
    Ok(())
}

async fn route(
    server: &Server<'_>,
    request: Request,
    notify: &Notify<'_>,
) -> Result<Body, RpcError> {
    let id = request.id;
    let members = match request.method.as_str() {
        "server/discover" => discover(server),
        "tools/list" => {
            let tools: Vec<Value> = server.tools.list().iter().map(Tool::to_json).collect();
            cacheable(json!({ "tools": tools }))
        }
        "tools/call" => call_tool(server, request.params, notify).await?,
        "subscriptions/listen" => return Ok(Body::Listen(acknowledged(&id))),
        other => return Err(RpcError::method_not_found(other)),
    };
    Ok(Body::Reply(result(&id, complete(server, members))))
}

fn discover(server: &Server<'_>) -> Map<String, Value> {
    cacheable(json!({
        "supportedVersions": SUPPORTED,
        "capabilities": server.info.capabilities(),
        "instructions": server.info.instructions,
    }))
}

fn cacheable(members: Value) -> Map<String, Value> {
    let mut members = match members {
        Value::Object(map) => map,
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) | Value::Array(_) => {
            Map::new()
        }
    };
    members.insert("ttlMs".to_owned(), Value::from(TTL_MS));
    members.insert("cacheScope".to_owned(), Value::from("public"));
    members
}

fn complete(server: &Server<'_>, mut members: Map<String, Value>) -> Value {
    members.insert("resultType".to_owned(), Value::from("complete"));
    members.insert(
        "_meta".to_owned(),
        json!({ SERVER_INFO: server.info.to_json() }),
    );
    Value::Object(members)
}

fn acknowledged(id: &Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "method": "notifications/subscriptions/acknowledged",
        "params": { "_meta": { SUBSCRIPTION_ID: id }, "notifications": {} },
    })
}
