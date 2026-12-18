//! The answer to one MCP message. Which era a request speaks is decided per request from the
//! request alone, so modern (`2026-07-28`) and legacy (`2025-11-25`..`2024-11-05`) clients are
//! served side by side with no state between requests.

use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{Map, Value, json};

use crate::error::{INTERNAL_ERROR, RpcError};
use crate::message::{Incoming, Request};
use crate::resource::{ResourceError, Resources};
use crate::tool::{Progress, ToolCall, Tools, UnknownTool};
use crate::version::{Era, is_modern_form};
use crate::{legacy, modern};

/// The `_meta` key of a request's protocol version.
pub const PROTOCOL_VERSION: &str = "io.modelcontextprotocol/protocolVersion";
/// The `_meta` key of a request's client capabilities.
pub const CLIENT_CAPABILITIES: &str = "io.modelcontextprotocol/clientCapabilities";
/// The `_meta` key of a result's server name and version.
pub const SERVER_INFO: &str = "io.modelcontextprotocol/serverInfo";
/// The `_meta` key that ties a notification to its `subscriptions/listen` request.
pub const SUBSCRIPTION_ID: &str = "io.modelcontextprotocol/subscriptionId";

/// Who the server says it is, and what it tells a model about itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ServerInfo {
    /// The implementation's name.
    pub name: &'static str,
    /// The name a person reads.
    pub title: &'static str,
    /// Its version.
    pub version: &'static str,
    /// What a model should know to use the tools well.
    pub instructions: String,
    /// Whether this server exposes MCP resources (`resources/list`, `resources/read`).
    pub has_resources: bool,
    /// The protocol extensions the server offers, keyed by identifier with settings JSON.
    pub extensions: Vec<(&'static str, Value)>,
}

impl ServerInfo {
    /// The `Implementation` object.
    #[must_use]
    pub fn to_json(&self) -> Value {
        json!({ "name": self.name, "title": self.title, "version": self.version })
    }

    /// The `capabilities` object: tools, optional resources, and any offered extensions.
    #[must_use]
    pub fn capabilities(&self) -> Value {
        let mut capabilities = Map::new();
        capabilities.insert("tools".to_owned(), json!({}));
        if self.has_resources {
            capabilities.insert("resources".to_owned(), json!({}));
        }
        if !self.extensions.is_empty() {
            let offered: Map<String, Value> = self
                .extensions
                .iter()
                .map(|(id, settings)| ((*id).to_owned(), settings.clone()))
                .collect();
            capabilities.insert("extensions".to_owned(), Value::Object(offered));
        }
        Value::Object(capabilities)
    }
}

/// Where the notifications of a request under way go (progress).
pub type Notify<'a> = dyn Fn(Value) + Send + Sync + 'a;

/// What to send back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    /// One JSON-RPC response.
    Reply(Value),
    /// Nothing: a notification was taken.
    Accepted,
    /// A notification stream opens with this acknowledgement and stays open until the client ends
    /// it; this server has no change to announce on it.
    Listen(Value),
}

/// The answer to one message, and the era it was answered in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Answer {
    /// The era of the request.
    pub era: Era,
    /// What to send back.
    pub body: Body,
}

/// The server: who it is, the tools it has, and its optional resources.
#[derive(Clone, Copy)]
pub struct Server<'a> {
    /// Its name, version and instructions.
    pub info: &'a ServerInfo,
    /// Its tools.
    pub tools: &'a dyn Tools,
    /// Its resources (direct resources and URI templates).
    pub resources: &'a dyn Resources,
}

impl Server<'_> {
    /// Answers `incoming`. `header_version` is the transport's own statement of the protocol
    /// version (for HTTP transports), when it has one.
    pub async fn answer(
        &self,
        incoming: Incoming,
        header_version: Option<&str>,
        notify: &Notify<'_>,
    ) -> Answer {
        let request = match incoming {
            Incoming::Request(request) => request,
            Incoming::Notification { .. } => {
                return Answer {
                    era: Era::Legacy,
                    body: Body::Accepted,
                };
            }
        };
        let era = era(&request, header_version);
        let body = match era {
            Era::Modern => modern::answer(self, request, notify).await,
            Era::Legacy => legacy::answer(self, request, notify).await,
        };
        Answer { era, body }
    }
}

/// The era of `request`: modern when it carries per-request metadata, when the transport names a
/// modern version, or when the method exists only there.
#[must_use]
pub fn era(request: &Request, header_version: Option<&str>) -> Era {
    let in_meta = meta(&request.params).is_some_and(|m| m.contains_key(PROTOCOL_VERSION));
    let in_header = header_version.is_some_and(is_modern_form);
    let only_modern = matches!(
        request.method.as_str(),
        "server/discover" | "subscriptions/listen"
    );
    if in_meta || in_header || only_modern {
        Era::Modern
    } else {
        Era::Legacy
    }
}

/// The `_meta` object of a request's parameters.
#[must_use]
pub fn meta(params: &Map<String, Value>) -> Option<&Map<String, Value>> {
    params.get("_meta").and_then(Value::as_object)
}

/// Runs the tool a `tools/call` names; the members of its result. Takes `params` by value so
/// large tool arguments (such as `write_file` contents) are moved without cloning.
pub(crate) async fn call_tool(
    server: &Server<'_>,
    mut params: Map<String, Value>,
    notify: &Notify<'_>,
) -> Result<Map<String, Value>, RpcError> {
    let Some(Value::String(name)) = params.remove("name") else {
        return Err(RpcError::invalid_params(
            "Invalid params for tools/call: `name` must be a string",
        ));
    };
    let arguments = match params.remove("arguments") {
        None | Some(Value::Null) => Map::new(),
        Some(Value::Object(arguments)) => arguments,
        Some(_) => {
            return Err(RpcError::invalid_params(
                "Invalid params for tools/call: `arguments` must be an object",
            ));
        }
    };
    let token = meta(&params)
        .and_then(|m| m.get("progressToken"))
        .filter(|t| t.is_string() || t.is_i64() || t.is_u64())
        .cloned();
    let sent = AtomicU64::new(0);
    let report = |line: &str| {
        let progress = sent.fetch_add(1, Ordering::Relaxed).saturating_add(1);
        notify(json!({
            "jsonrpc": "2.0",
            "method": "notifications/progress",
            "params": { "progressToken": token, "progress": progress, "message": line },
        }));
    };
    let err_name = name.clone();
    let call = ToolCall { name, arguments };
    let progress = token.is_some().then_some(&report as &Progress<'_>);
    match server.tools.call(call, progress).await {
        Ok(result) => Ok(result.to_json()),
        Err(UnknownTool) => Err(RpcError::invalid_params(format!(
            "Unknown tool: {err_name}"
        ))),
    }
}

/// Reads the resource a `resources/read` names; returns `{ "contents": [...] }`.
pub(crate) async fn read_resource(
    server: &Server<'_>,
    mut params: Map<String, Value>,
    era: Era,
) -> Result<Value, RpcError> {
    let Some(Value::String(uri)) = params.remove("uri") else {
        return Err(RpcError::invalid_params(
            "Invalid params for resources/read: `uri` must be a string",
        ));
    };
    if uri.is_empty() {
        return Err(RpcError::invalid_params(
            "Invalid params for resources/read: `uri` must not be empty",
        ));
    }
    match server.resources.read(uri).await {
        Ok(content) => Ok(json!({ "contents": [content.to_json()] })),
        Err(ResourceError::NotFound(missing)) => Err(RpcError::resource_not_found(&missing, era)),
        Err(ResourceError::Failed(why)) => Err(RpcError::new(INTERNAL_ERROR, why)),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic, reason = "test code")]
mod tests {
    use std::task::{Context, Poll, Waker};

    use super::*;
    use crate::resource::{NoResources, ResourceContent, TERMINAL_APP_URI, ui_extension};
    use crate::tool::{Calling, Effect, Tool, ToolResult};

    struct Echo;

    impl Tools for Echo {
        fn list(&self) -> Vec<Tool> {
            vec![Tool {
                name: "echo",
                title: "Echo",
                description: "Echoes.",
                input_schema: json!({"type": "object", "properties": {}}),
                output_schema: None,
                effect: Effect::Reads,
                open_world: false,
                ui: None,
            }]
        }

        fn call<'a>(&'a self, call: ToolCall, progress: Option<&'a Progress<'a>>) -> Calling<'a> {
            Box::pin(async move {
                if call.name != "echo" {
                    return Err(UnknownTool);
                }
                if let Some(report) = progress {
                    report("working");
                }
                Ok(ToolResult::text("ok"))
            })
        }
    }

    struct StaticRes;

    impl Resources for StaticRes {
        fn list(&self) -> Vec<crate::Resource> {
            vec![crate::terminal_app_resource()]
        }

        fn read(&self, uri: String) -> crate::Reading<'_> {
            Box::pin(async move {
                if uri == TERMINAL_APP_URI {
                    Ok(ResourceContent {
                        uri,
                        mime_type: crate::MCP_APP_MIME.to_owned(),
                        text: "<!DOCTYPE html><html></html>".to_owned(),
                        meta: None,
                    })
                } else {
                    Err(ResourceError::NotFound(uri))
                }
            })
        }
    }

    fn block_once<F: Future>(future: F) -> F::Output {
        let waker = Waker::noop();
        let mut cx = Context::from_waker(waker);
        let mut pinned = std::pin::pin!(future);
        match pinned.as_mut().poll(&mut cx) {
            Poll::Ready(out) => out,
            Poll::Pending => panic!("expected immediately ready future"),
        }
    }

    #[test]
    fn serves_legacy_modern_and_resources() {
        let info = ServerInfo {
            name: "localixd",
            title: "localixd",
            version: "0.1.0",
            instructions: "help".to_owned(),
            has_resources: true,
            extensions: vec![ui_extension()],
        };
        let server = Server {
            info: &info,
            tools: &Echo,
            resources: &StaticRes,
        };
        let init = crate::read(
            br#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}"#,
        )
        .unwrap();
        let Body::Reply(reply) = block_once(server.answer(init, None, &|_| {})).body else {
            panic!("expected reply");
        };
        assert_eq!(reply["result"]["protocolVersion"], "2024-11-05");
        assert_eq!(
            reply["result"]["capabilities"]["extensions"]["io.modelcontextprotocol/ui"]["mimeTypes"]
                [0],
            "text/html;profile=mcp-app"
        );

        let missing_modern = crate::read(
            br#"{"jsonrpc":"2.0","id":2,"method":"resources/read","params":{"uri":"localix://nope","_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}"#,
        )
        .unwrap();
        let Body::Reply(err_modern) = block_once(server.answer(missing_modern, None, &|_| {})).body
        else {
            panic!("expected reply");
        };
        assert_eq!(err_modern["error"]["code"], -32602);
        assert_eq!(err_modern["error"]["data"]["uri"], "localix://nope");

        let missing_legacy = crate::read(
            br#"{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"localix://nope"}}"#,
        )
        .unwrap();
        let Body::Reply(err_legacy) = block_once(server.answer(missing_legacy, None, &|_| {})).body
        else {
            panic!("expected reply");
        };
        assert_eq!(err_legacy["error"]["code"], -32002);
        assert_eq!(err_legacy["error"]["data"]["uri"], "localix://nope");

        let no_res_server = Server {
            info: &info,
            tools: &Echo,
            resources: &NoResources,
        };
        let list = crate::read(
            br#"{"jsonrpc":"2.0","id":4,"method":"resources/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}"#,
        )
        .unwrap();
        let Body::Reply(listed) = block_once(no_res_server.answer(list, None, &|_| {})).body else {
            panic!("expected reply");
        };
        assert_eq!(listed["result"]["resources"], json!([]));
        assert_eq!(listed["result"]["cacheScope"], "public");
    }
}
