//! The JSON-RPC a harness posts to the MCP bridge, read once at its edge into a closed
//! [`Message`] (P3: the core never compares a method's text past here), and the responses the
//! bridge answers with: the client's, or its own when no client holds the server.

use serde_json::{Map, Value, json};

/// What the bridge does for an MCP method: the ones it answers itself when no client holds the
/// server, and the rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Kind {
    /// `initialize`: the last answer stands in.
    Initialize,
    /// `tools/list`: the last answer stands in.
    ToolsList,
    /// `tools/call`: a result the agent reads, saying why the tool cannot run.
    ToolsCall,
    /// `ping`: answered `{}`.
    Ping,
    /// Anything else: an error.
    Other,
}

impl Kind {
    fn of(method: &str) -> Self {
        match method {
            "initialize" => Self::Initialize,
            "tools/list" => Self::ToolsList,
            "tools/call" => Self::ToolsCall,
            "ping" => Self::Ping,
            _ => Self::Other,
        }
    }

    /// Whether its last result is kept for a closed client to stand in for.
    pub(super) const fn remembered(self) -> bool {
        matches!(self, Self::Initialize | Self::ToolsList)
    }
}

/// One posted message, read.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Message {
    /// A request: answered with its response.
    Request {
        /// Its JSON-RPC id, as it came, for the response.
        id: Value,
        /// Its method.
        method: String,
        /// What the bridge does for that method.
        kind: Kind,
        /// Its params, an object or none.
        params: Option<Map<String, Value>>,
    },
    /// A notification or a response: taken, answered `202` with nothing.
    Taken,
    /// A request the bridge refuses as it is (its params not an object), with its response.
    Refused(Value),
    /// Not one JSON-RPC message, with the error that says why (`400`).
    Invalid(Value),
}

/// The JSON-RPC error codes the bridge answers with itself.
const INVALID_REQUEST: i64 = -32600;
const INVALID_PARAMS: i64 = -32602;
const INTERNAL: i64 = -32603;

/// The server name of the browser beside a chat, which the side panel of Chrome serves.
const BROWSER_SERVER: &str = "browser";

/// What a `tools/call` reads when no client serves the server, by what serves it: which
/// application a chat's window is of is not known here, so none is named.
const CLOSED_BROWSER: &str = "The browser panel of this chat is closed: open the chat in Chrome's \
                              side panel to use the browser.";
const CLOSED_WINDOW: &str = "The application this chat's window is of is not open: open it on the \
                             computer to use its pages, files or terminals.";
const CLOSED_APPLICATION: &str = "The application that serves these tools is not open: open it, \
                                  with this chat, to use them.";

/// What any other call of a server no client serves is answered with.
const CLOSED: &str = "the client that serves this MCP server is not connected";

impl Message {
    /// Reads a posted message: an object with a `method` and an `id` is a request, one with a
    /// `method` alone a notification, one with a `result` or an `error` a response; anything else
    /// (a batch, a scalar) is not one message.
    pub(super) fn read(message: Value) -> Self {
        let Value::Object(mut fields) = message else {
            return Self::Invalid(error(
                &Value::Null,
                INVALID_REQUEST,
                "not one JSON-RPC message",
            ));
        };
        let id = fields
            .remove("id")
            .filter(|id| id.is_string() || id.is_number());
        let method = match fields.remove("method") {
            Some(Value::String(method)) => method,
            Some(_) => {
                return Self::Invalid(error(&Value::Null, INVALID_REQUEST, "a method is a string"));
            }
            None if fields.contains_key("result") || fields.contains_key("error") => {
                return Self::Taken;
            }
            None => return Self::Invalid(error(&Value::Null, INVALID_REQUEST, "no method")),
        };
        let Some(id) = id else {
            return Self::Taken;
        };
        let params = match fields.remove("params") {
            None | Some(Value::Null) => None,
            Some(Value::Object(params)) => Some(params),
            Some(_) => return Self::Refused(error(&id, INVALID_PARAMS, "params are an object")),
        };
        let kind = Kind::of(&method);
        Self::Request {
            id,
            method,
            kind,
            params,
        }
    }
}

/// A JSON-RPC result for the request `id`.
pub(super) fn result(id: &Value, result: Value) -> Value {
    let fields = [
        ("jsonrpc".to_owned(), Value::from("2.0")),
        ("id".to_owned(), id.clone()),
        ("result".to_owned(), result),
    ];
    Value::Object(fields.into_iter().collect())
}

/// A JSON-RPC error for the request `id`.
pub(super) fn error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// An error the bridge says itself (a client gone, a wait past its bound): `-32603`.
pub(super) fn failed(id: &Value, message: &str) -> Value {
    error(id, INTERNAL, message)
}

/// The response to the request `id` of `kind` when no client serves its `server`: the last
/// answer of `initialize` or `tools/list` (`last`) when there is one, a result the agent reads for
/// `tools/call`, `{}` for `ping`, else an error, so a turn goes on.
pub(super) fn closed(id: &Value, server: &str, kind: Kind, last: Option<&Value>) -> Value {
    match (kind, last) {
        (Kind::Initialize | Kind::ToolsList, Some(last)) => result(id, last.clone()),
        (Kind::ToolsCall, _) => {
            let text = match server {
                super::WINDOW_SERVER => CLOSED_WINDOW,
                BROWSER_SERVER => CLOSED_BROWSER,
                _ => CLOSED_APPLICATION,
            };
            result(
                id,
                json!({ "content": [{ "type": "text", "text": text }], "isError": true }),
            )
        }
        (Kind::Ping, _) => result(id, json!({})),
        (Kind::Initialize | Kind::ToolsList | Kind::Other, _) => failed(id, CLOSED),
    }
}
