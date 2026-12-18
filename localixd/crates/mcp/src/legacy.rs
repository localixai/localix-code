//! Requests of the legacy era (`2025-11-25` and earlier): `initialize` agrees on a revision, then
//! the requests come bare.

use serde_json::{Value, json};

use crate::error::{RpcError, result};
use crate::message::Request;
use crate::resource::{Resource, ResourceTemplate};
use crate::serve::{Body, Notify, Server, call_tool, read_resource};
use crate::tool::Tool;
use crate::version::{Era, LEGACY, is_legacy};

pub(crate) async fn answer(server: &Server<'_>, request: Request, notify: &Notify<'_>) -> Body {
    let id = request.id;
    let answered = match request.method.as_str() {
        "initialize" => Ok(initialize(server, &request.params)),
        "ping" => Ok(json!({})),
        "tools/list" => {
            let tools: Vec<Value> = server.tools.list().iter().map(Tool::to_json).collect();
            Ok(json!({ "tools": tools }))
        }
        "tools/call" => call_tool(server, request.params, notify)
            .await
            .map(Value::Object),
        "resources/list" => {
            let resources: Vec<Value> = server
                .resources
                .list()
                .iter()
                .map(Resource::to_json)
                .collect();
            Ok(json!({ "resources": resources }))
        }
        "resources/templates/list" => {
            let templates: Vec<Value> = server
                .resources
                .templates()
                .iter()
                .map(ResourceTemplate::to_json)
                .collect();
            Ok(json!({ "resourceTemplates": templates }))
        }
        "resources/read" => read_resource(server, request.params, Era::Legacy).await,
        other => Err(RpcError::method_not_found(other)),
    };
    Body::Reply(match answered {
        Ok(value) => result(&id, value),
        Err(error) => error.reply(Some(&id)),
    })
}

/// The handshake: the client's revision when this server speaks it, else the newest legacy one.
fn initialize(server: &Server<'_>, params: &serde_json::Map<String, Value>) -> Value {
    let asked = params.get("protocolVersion").and_then(Value::as_str);
    let version = asked.filter(|v| is_legacy(v)).unwrap_or(LEGACY[0]);
    json!({
        "protocolVersion": version,
        "capabilities": server.info.capabilities(),
        "serverInfo": server.info.to_json(),
        "instructions": server.info.instructions,
    })
}
