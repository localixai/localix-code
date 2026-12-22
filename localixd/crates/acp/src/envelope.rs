//! The JSON-RPC 2.0 envelope of one line, read and written: a request, a notification or an
//! answer, or why a line is none of them (ACP's "Transports" and "Errors" pages). Text in, a
//! message out, and back; nothing here waits or remembers. A good line is read in one pass; only
//! one that is no message is read again, to say what is wrong with it.
//!
//! Where JSON-RPC leaves a line's reader a choice, a peer is never left waiting: a request whose
//! envelope is wrong is refused under its own id when that can be read, and an answer nobody can
//! read is said to be one, so what waits for it fails at once ([`Unread`]).

use std::borrow::Cow;

use localixd_contracts::acp::Error;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};

/// How much of a line that is not JSON its sender is shown, in characters: enough to know it by,
/// never the whole of what may be tens of megabytes (S6).
const SHOWN: usize = 200;

/// The id a request carries on the wire (ACP's `RequestId`), said back by its answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Id {
    /// An integer.
    Number(i64),
    /// A text.
    Text(String),
    /// `null`: allowed, and what an error answers when its request's id could not be read.
    Null,
}

impl Id {
    /// The id `value` is; none for a fraction, a flag or anything composite.
    pub(crate) fn read(value: Value) -> Option<Self> {
        match value {
            Value::Null => Some(Self::Null),
            Value::Number(number) => number.as_i64().map(Self::Number),
            Value::String(text) => Some(Self::Text(text)),
            Value::Bool(_) | Value::Array(_) | Value::Object(_) => None,
        }
    }
}

/// One message as it came.
#[derive(Debug, Clone, PartialEq)]
pub enum Message {
    /// A request, answered once under its id.
    Request {
        /// Its sender's id for it.
        id: Id,
        /// The method.
        method: String,
        /// An object, an array, or `null` when it has none.
        params: Value,
    },
    /// A notification, never answered.
    Notification {
        /// The method.
        method: String,
        /// An object, an array, or `null` when it has none.
        params: Value,
    },
    /// The answer to a request.
    Answer {
        /// The request's id.
        id: Id,
        /// Its result, or its error.
        result: Result<Value, Error>,
    },
}

/// Why a line is no message.
#[derive(Debug, Clone, PartialEq)]
pub enum Unread {
    /// It is no request, notification or answer: its sender is told `error`, under the id the
    /// line names, `null` when it names none that can be read (JSON-RPC 2.0, section 5).
    Refused {
        /// Whose refusal it is.
        id: Id,
        /// What is wrong.
        error: Box<Error>,
    },
    /// It is an answer, to the request its id names, and says neither one result nor one error.
    /// An answer is never answered: whoever waits for this one is told.
    Answer(Option<Id>),
}

impl Message {
    /// The message `line` holds.
    ///
    /// # Errors
    /// [`Unread`] when it holds none, with what each end is told.
    pub fn read(line: &str) -> Result<Self, Unread> {
        // An array would be read as the members in their order: it is a batch, which ACP has not.
        if line.trim_start().starts_with('{')
            && let Ok(members) = serde_json::from_str::<Members<'_>>(line)
            && let Some(message) = members.message()
        {
            return Ok(message);
        }
        Err(unread(line))
    }
}

const VERSION: &str = "2.0";

/// A request's line.
///
/// # Errors
/// The serializer's, which no JSON value gives; the same for the lines below.
pub fn request(
    id: &Id,
    method: &str,
    params: Option<&impl Serialize>,
) -> serde_json::Result<String> {
    serde_json::to_string(&Called {
        jsonrpc: VERSION,
        id: Some(id),
        method,
        params,
    })
}

/// A notification's line.
///
/// # Errors
/// As [`request`]'s.
pub fn notification(method: &str, params: Option<&impl Serialize>) -> serde_json::Result<String> {
    serde_json::to_string(&Called {
        jsonrpc: VERSION,
        id: None,
        method,
        params,
    })
}

/// An answer's line.
///
/// # Errors
/// As [`request`]'s.
pub fn answer(id: &Id, result: Result<&impl Serialize, &Error>) -> serde_json::Result<String> {
    serde_json::to_string(&Answered {
        jsonrpc: VERSION,
        id,
        result: result.ok(),
        error: result.err(),
    })
}

/// A request's or a notification's members, in the order JSON-RPC's own examples write them.
#[derive(Serialize)]
struct Called<'a, P> {
    jsonrpc: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<&'a Id>,
    method: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    params: Option<&'a P>,
}

/// An answer's.
#[derive(Serialize)]
struct Answered<'a, R> {
    jsonrpc: &'static str,
    id: &'a Id,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<&'a R>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'a Error>,
}

/// A message's members as they came; one JSON-RPC does not name is ignored, one said twice makes
/// the line no message.
#[derive(Deserialize)]
struct Members<'a> {
    #[serde(borrow)]
    jsonrpc: Cow<'a, str>,
    #[serde(default, deserialize_with = "present")]
    id: Option<Value>,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    params: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    result: Option<Value>,
    /// None when `null`: some libraries write it beside every result.
    #[serde(default)]
    error: Option<Value>,
}

/// A member that is there, `null` or not (serde reads a null `Option` as one left out).
fn present<'de, D: Deserializer<'de>>(member: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(member).map(Some)
}

impl Members<'_> {
    /// The one message these members make, when they make one.
    fn message(self) -> Option<Message> {
        if self.jsonrpc != VERSION {
            return None;
        }
        let params = match self.params {
            None => Value::Null,
            Some(params) if params.is_object() || params.is_array() => params,
            Some(_) => return None,
        };
        match (self.method, self.id, self.result, self.error) {
            (Some(method), None, None, None) => Some(Message::Notification { method, params }),
            (Some(method), Some(id), None, None) => Some(Message::Request {
                id: Id::read(id)?,
                method,
                params,
            }),
            (None, Some(id), Some(result), None) => Some(Message::Answer {
                id: Id::read(id)?,
                result: Ok(result),
            }),
            (None, Some(id), None | Some(Value::Null), Some(error)) => Some(Message::Answer {
                id: Id::read(id)?,
                result: Err(serde_json::from_value(error).ok()?),
            }),
            _ => None,
        }
    }
}

/// What is wrong with a line that is no message.
fn unread(line: &str) -> Unread {
    let refused = |id: Option<Id>, error: Error| Unread::Refused {
        id: id.unwrap_or(Id::Null),
        error: Box::new(error),
    };
    let mut members = match serde_json::from_str::<Value>(line) {
        Ok(Value::Object(members)) => members,
        Ok(Value::Array(_)) => {
            let why = "JSON-RPC batches are not supported; send each message individually";
            return refused(None, Error::invalid_request().data(why));
        }
        Ok(_) => return refused(None, Error::invalid_request()),
        Err(_) => {
            let shown: String = line.chars().take(SHOWN).collect();
            return refused(None, Error::parse_error().data(json!({ "line": shown })));
        }
    };
    let id = members.remove("id").and_then(Id::read);
    let answers = members.contains_key("result") || members.contains_key("error");
    if answers && !members.contains_key("method") {
        return Unread::Answer(id);
    }
    refused(id, Error::invalid_request())
}
