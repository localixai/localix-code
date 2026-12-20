//! A refusal's body as problem details (RFC 9457): `{"type":"about:blank","title","status"}`, and
//! `error`, the relay's own word for why (docs/RELAY.md, "Close codes"), as an extension member
//! where it has one, so a client reads the reason as it always did.

use serde_json::json;

/// The media type of a problem's body.
pub const PROBLEM: &str = "application/problem+json";

/// The body of a refusal of `status`, titled `title`, with the relay's word `error` when it has
/// one.
#[must_use]
pub fn problem_json(status: u16, title: &str, error: Option<&str>) -> String {
    let mut body = json!({ "type": "about:blank", "title": title, "status": status });
    if let (Some(error), Some(object)) = (error, body.as_object_mut()) {
        object.insert("error".into(), error.into());
    }
    body.to_string()
}
