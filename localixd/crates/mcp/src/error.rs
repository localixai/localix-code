//! JSON-RPC 2.0 error codes and replies as MCP uses them: standard JSON-RPC codes plus the MCP
//! transport/version range.

use serde_json::{Value, json};

use crate::version::{Era, SUPPORTED};

/// The JSON text could not be parsed.
pub const PARSE_ERROR: i64 = -32700;
/// The message is not a request or a notification.
pub const INVALID_REQUEST: i64 = -32600;
/// The method is not one this server implements.
pub const METHOD_NOT_FOUND: i64 = -32601;
/// The parameters are missing or malformed.
pub const INVALID_PARAMS: i64 = -32602;
/// The server failed.
pub const INTERNAL_ERROR: i64 = -32603;
/// Legacy MCP resource not found code (`<= 2025-11-25`); modern (`2026-07-28`, SEP-2164) uses `-32602`.
pub const RESOURCE_NOT_FOUND: i64 = -32002;
/// The HTTP headers do not match the body.
pub const HEADER_MISMATCH: i64 = -32020;
/// The request's protocol version is not served.
pub const UNSUPPORTED_PROTOCOL_VERSION: i64 = -32022;

/// A JSON-RPC error object.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RpcError {
    /// The error's numeric code.
    pub code: i64,
    /// One sentence saying what is wrong.
    pub message: String,
    /// Optional structured detail for the receiver.
    pub data: Option<Box<Value>>,
}

impl RpcError {
    /// An error of `code` with no extra data.
    #[must_use]
    pub fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }

    /// The parameters are missing or malformed.
    #[must_use]
    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(INVALID_PARAMS, message)
    }

    /// The method is not implemented.
    #[must_use]
    pub fn method_not_found(method: &str) -> Self {
        Self::new(METHOD_NOT_FOUND, format!("Method not found: {method}"))
    }

    /// The HTTP headers and the body disagree.
    #[must_use]
    pub fn header_mismatch(message: impl Into<String>) -> Self {
        Self::new(HEADER_MISMATCH, message)
    }

    /// `requested` is not a revision this server speaks; the data lists the ones it does.
    #[must_use]
    pub fn unsupported_version(requested: &str) -> Self {
        Self {
            code: UNSUPPORTED_PROTOCOL_VERSION,
            message: "Unsupported protocol version".to_owned(),
            data: Some(Box::new(
                json!({ "supported": SUPPORTED, "requested": requested }),
            )),
        }
    }

    /// The requested resource URI does not exist (SEP-2164: `-32602` in modern, `-32002` in legacy).
    #[must_use]
    pub fn resource_not_found(uri: &str, era: Era) -> Self {
        let code = match era {
            Era::Modern => INVALID_PARAMS,
            Era::Legacy => RESOURCE_NOT_FOUND,
        };
        Self {
            code,
            message: format!("Resource not found: {uri}"),
            data: Some(Box::new(json!({ "uri": uri }))),
        }
    }

    /// The JSON-RPC error response to the request `id` (none when the id could not be read).
    #[must_use]
    pub fn reply(&self, id: Option<&Value>) -> Value {
        let mut error = json!({ "code": self.code, "message": self.message });
        if let (Some(data), Some(object)) = (self.data.as_deref(), error.as_object_mut()) {
            object.insert("data".to_owned(), data.clone());
        }
        let mut reply = json!({ "jsonrpc": "2.0", "error": error });
        if let (Some(id), Some(object)) = (id, reply.as_object_mut()) {
            object.insert("id".to_owned(), id.clone());
        }
        reply
    }
}

/// The JSON-RPC result response to the request `id`.
#[must_use]
pub fn result(id: &Value, result: Value) -> Value {
    let mut object = serde_json::Map::new();
    object.insert("jsonrpc".to_owned(), Value::from("2.0"));
    object.insert("id".to_owned(), id.clone());
    object.insert("result".to_owned(), result);
    Value::Object(object)
}
