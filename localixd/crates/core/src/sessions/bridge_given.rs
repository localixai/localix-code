//! The bridge's servers a harness is sent, by what it advertised: ACP gives an agent an `http` MCP
//! server only when its `initialize` said it takes them (`bridge.rs` says why that is read as each
//! request goes to the harness).

use localixd_contracts::acp::McpServer;
use serde_json::Value;

/// Where a harness advertises `http` MCP servers in its `initialize` answer as the core reads it:
/// ACP v2's `session.mcp.http`, where the translator also puts a v1 harness's
/// `mcpCapabilities.http` (`acp1`, D3).
const TAKES_HTTP: [&str; 3] = ["session", "mcp", "http"];

/// Cuts from `servers` (a request's `mcpServers`, as `Bridge::servers` gave them) the bridge's
/// `http` ones, at an address under `base`, when the harness's `capabilities` do not advertise
/// `http` MCP servers or are not known; every other entry stays as it came. How many were cut.
pub(crate) fn for_harness(base: &str, capabilities: Option<&Value>, servers: &mut Value) -> usize {
    let Some(list) = servers.as_array_mut() else {
        return 0;
    };
    if crate::harnesses::advertises(capabilities, &TAKES_HTTP) {
        return 0;
    }
    let under = format!("{base}/");
    let before = list.len();
    list.retain(|entry| !bridged(entry, &under));
    before.saturating_sub(list.len())
}

/// Whether an entry of `mcpServers` is an `http` server at an address `under` the bridge's base,
/// read as the schema's type (never by its text).
fn bridged(entry: &Value, under: &str) -> bool {
    if let Ok(McpServer::Http(http)) = serde_json::from_value::<McpServer>(entry.clone()) {
        return http.url.starts_with(under);
    }
    false
}
