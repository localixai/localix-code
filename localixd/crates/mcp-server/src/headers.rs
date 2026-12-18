//! Header helpers for `code-mcp`: single-value header extraction with RFC 9110 OWS trimming and
//! modern MCP (`2026-07-28`) request-header mirror validation (`MCP-Protocol-Version`,
//! `Mcp-Method`, `Mcp-Name`).

use axum::http::HeaderMap;
use localixd_contracts::wire::base64::decode as decode_base64;
use localixd_mcp::serve::{PROTOCOL_VERSION, meta};
use localixd_mcp::{Request, RpcError};
use serde_json::Value;

/// Returns the header's ASCII value with RFC 9110 optional whitespace (`SP` / `HTAB`) trimmed
/// when present exactly once.
pub(crate) fn one<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut all = headers.get_all(name).iter();
    let (value, None) = (all.next()?, all.next()) else {
        return None;
    };
    Some(value.to_str().ok()?.trim_matches([' ', '\t']))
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
    let body_key = match request.method.as_str() {
        "tools/call" => "name",
        "resources/read" => "uri",
        _ => return Ok(()),
    };
    let name = one(headers, "mcp-name").ok_or_else(|| missing("Mcp-Name"))?;
    let body = request
        .params
        .get(body_key)
        .and_then(Value::as_str)
        .unwrap_or_default();
    match decode_sentinel(name) {
        Some(decoded) if decoded == body => Ok(()),
        Some(_) | None => Err(mismatch("Mcp-Name", name, body)),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic, reason = "test code")]
mod tests {
    use axum::http::HeaderValue;
    use localixd_contracts::wire::base64::encode as encode_base64;
    use localixd_mcp::{Incoming, read};

    use super::*;

    fn req(raw: &[u8]) -> Request {
        let Incoming::Request(r) = read(raw).unwrap() else {
            panic!("expected request");
        };
        r
    }

    #[test]
    fn trims_rfc9110_ows_and_validates_resources_read_mcp_name() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "mcp-protocol-version",
            HeaderValue::from_static(" \t2026-07-28\t "),
        );
        headers.insert("mcp-method", HeaderValue::from_static(" resources/read "));
        let encoded = format!("=?base64?{}?=", encode_base64(b"ui://localix/terminal"));
        headers.insert("mcp-name", HeaderValue::from_str(&encoded).unwrap());
        let request = req(
            br#"{"jsonrpc":"2.0","id":1,"method":"resources/read","params":{"uri":"ui://localix/terminal","_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}"#,
        );
        check(&headers, &request).unwrap();
    }

    #[test]
    fn rejects_mismatched_resources_read_mcp_name() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "mcp-protocol-version",
            HeaderValue::from_static("2026-07-28"),
        );
        headers.insert("mcp-method", HeaderValue::from_static("resources/read"));
        headers.insert("mcp-name", HeaderValue::from_static("ui://localix/other"));
        let request = req(
            br#"{"jsonrpc":"2.0","id":1,"method":"resources/read","params":{"uri":"ui://localix/terminal","_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}"#,
        );
        let err = check(&headers, &request).unwrap_err();
        assert_eq!(err.code, localixd_mcp::error::HEADER_MISMATCH);
    }
}
