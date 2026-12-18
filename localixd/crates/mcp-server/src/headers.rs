//! Header helpers for `code-mcp`: single-value header extraction and modern MCP (`2026-07-28`)
//! request-header mirror validation (`MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`).

use axum::http::HeaderMap;
use localixd_contracts::wire::base64::decode as decode_base64;
use localixd_mcp::serve::{PROTOCOL_VERSION, meta};
use localixd_mcp::{Request, RpcError};
use serde_json::Value;

/// Returns the header's ASCII value when present exactly once.
pub(crate) fn one<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut all = headers.get_all(name).iter();
    let (value, None) = (all.next()?, all.next()) else {
        return None;
    };
    value.to_str().ok()
}

fn decode_sentinel(value: &str) -> Option<String> {
    match value
        .strip_prefix("=?base64?")
        .and_then(|rest| rest.strip_suffix("?="))
    {
        Some(encoded) => String::from_utf8(decode_base64(encoded).ok()?).ok(),
        None => Some(value.to_owned()),
    }
}

/// Verifies that modern MCP HTTP headers agree with the JSON-RPC request body.
pub(crate) fn check(headers: &HeaderMap, request: &Request) -> Result<(), RpcError> {
    let mismatch = |name: &str, header: &str, body: &str| {
        RpcError::header_mismatch(format!(
            "Header mismatch: {name} header value '{header}' does not match body value '{body}'"
        ))
    };
    let missing = |name: &str| {
        RpcError::header_mismatch(format!("Header mismatch: the {name} header is required"))
    };
    let version =
        one(headers, "mcp-protocol-version").ok_or_else(|| missing("MCP-Protocol-Version"))?;
    let in_body = meta(&request.params)
        .and_then(|map| map.get(PROTOCOL_VERSION))
        .and_then(Value::as_str);
    if let Some(body) = in_body.filter(|body| *body != version) {
        return Err(mismatch("MCP-Protocol-Version", version, body));
    }
    let method = one(headers, "mcp-method").ok_or_else(|| missing("Mcp-Method"))?;
    if method != request.method {
        return Err(mismatch("Mcp-Method", method, &request.method));
    }
    if request.method != "tools/call" {
        return Ok(());
    }
    let name = one(headers, "mcp-name").ok_or_else(|| missing("Mcp-Name"))?;
    let body = request
        .params
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default();
    match decode_sentinel(name) {
        Some(decoded) if decoded == body => Ok(()),
        Some(_) | None => Err(mismatch("Mcp-Name", name, body)),
    }
}
