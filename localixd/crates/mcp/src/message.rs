//! One JSON-RPC message from a client read into a request or a notification: a request has a
//! string or integer id, never null; a client sends no responses.

use serde_json::{Map, Value};

use crate::error::{INVALID_REQUEST, PARSE_ERROR, RpcError};

/// A request: it gets exactly one response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    /// The id the response repeats: a string or an integer.
    pub id: Value,
    /// The method.
    pub method: String,
    /// The parameters; an absent `params` is an empty object.
    pub params: Map<String, Value>,
}

/// What a client sent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Incoming {
    /// A request.
    Request(Request),
    /// A notification: no response.
    Notification {
        /// The method.
        method: String,
        /// The parameters.
        params: Map<String, Value>,
    },
}

/// Why a message could not be read: the error, and the id when it could still be read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Unreadable {
    /// The request's id, when the message had a usable one.
    pub id: Option<Box<Value>>,
    /// What is wrong.
    pub error: RpcError,
}

impl Unreadable {
    /// The error response to send back.
    #[must_use]
    pub fn reply(&self) -> Value {
        self.error.reply(self.id.as_deref())
    }
}

/// Reads one message from its JSON bytes.
///
/// # Errors
/// When the text is not JSON, or not a JSON-RPC 2.0 request or notification.
pub fn read(text: &[u8]) -> Result<Incoming, Unreadable> {
    let value: Value = serde_json::from_slice(text).map_err(|error| Unreadable {
        id: None,
        error: RpcError::new(PARSE_ERROR, format!("Parse error: {error}")),
    })?;
    from_value(value)
}

/// Reads one message from a parsed JSON value.
///
/// # Errors
/// When the value is not a JSON-RPC 2.0 request or notification.
pub fn from_value(value: Value) -> Result<Incoming, Unreadable> {
    let Value::Object(mut object) = value else {
        return Err(invalid(None, "a message is one JSON object"));
    };
    let id = object.remove("id");
    let usable = id.as_ref().filter(|id| is_id(id)).cloned();
    if object.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
        return Err(invalid(usable, "`jsonrpc` must be \"2.0\""));
    }
    let Some(Value::String(method)) = object.remove("method") else {
        return Err(invalid(usable, "`method` must be a string"));
    };
    let params = match object.remove("params") {
        None => Map::new(),
        Some(Value::Object(params)) => params,
        Some(_) => return Err(invalid(usable, "`params` must be an object")),
    };
    match (id, usable) {
        (None, _) => Ok(Incoming::Notification { method, params }),
        (Some(_), Some(id)) => Ok(Incoming::Request(Request { id, method, params })),
        (Some(_), None) => Err(invalid(None, "`id` must be a string or an integer")),
    }
}

fn is_id(id: &Value) -> bool {
    id.is_string() || id.is_i64() || id.is_u64()
}

fn invalid(id: Option<Value>, message: &str) -> Unreadable {
    Unreadable {
        id: id.map(Box::new),
        error: RpcError::new(INVALID_REQUEST, format!("Invalid request: {message}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_requests_notifications_and_errors() {
        let req = read(br#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#).unwrap();
        assert_eq!(
            req,
            Incoming::Request(Request {
                id: json!(1),
                method: "ping".to_owned(),
                params: Map::new(),
            })
        );
        let note = read(br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).unwrap();
        assert_eq!(
            note,
            Incoming::Notification {
                method: "notifications/initialized".to_owned(),
                params: Map::new(),
            }
        );
        assert_eq!(read(b"{").unwrap_err().error.code, PARSE_ERROR);
        assert_eq!(
            read(br#"{"jsonrpc":"2.0","id":null,"method":"ping"}"#)
                .unwrap_err()
                .error
                .code,
            INVALID_REQUEST
        );
    }
}
