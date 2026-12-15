//! A client's own MCP server (`acp`) through the real daemon (`localixd acp --embedded`) and a
//! real harness (the test kit's `fake-agent`): the daemon offers `acp` servers, the harness is
//! given the bridge's loopback `http` server for one, a call it posts there reaches the client as
//! `mcp/message` (checked against ACP's schema, as every message of the conformance client is),
//! and the client's answer is what the harness reads back over HTTP. A harness that takes only
//! `stdio` servers (ACP: it advertised no `http` ones, in v2's `session.mcp` or v1's
//! `mcpCapabilities`) is given none of the bridge's, and its chat starts without them.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::path::Path;

use localixd_conformance::{Daemon, Failure};
use serde_json::{Value, json};

fn daemon() -> Daemon {
    Daemon::start(Path::new(env!("CARGO_BIN_EXE_localixd"))).unwrap()
}

/// A daemon whose harness, the fake agent, is started with `env` (a TOML inline table's
/// entries): its entry ends `harnesses.toml`, so the line appended is its.
fn daemon_with(env: &str) -> Daemon {
    Daemon::start_with(Path::new(env!("CARGO_BIN_EXE_localixd")), |home| {
        let config = home.path().join("harnesses.toml");
        let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
        let mut harnesses = std::fs::read_to_string(&config).map_err(failed)?;
        harnesses.push_str("env = { ");
        harnesses.push_str(env);
        harnesses.push_str(" }\n");
        std::fs::write(&config, harnesses).map_err(failed)
    })
    .unwrap()
}

/// The params of every `session/update` the daemon sent so far, in order.
fn sent_updates(daemon: &Daemon) -> Vec<Value> {
    daemon
        .trace()
        .lines(&[], &[])
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|line| line["msg"]["method"] == "session/update")
        .map(|line| line["msg"]["params"].clone())
        .collect()
}

/// What the agent said in its turns, its chunks joined.
fn said(daemon: &Daemon) -> String {
    sent_updates(daemon)
        .iter()
        .filter(|note| note["update"]["sessionUpdate"] == "agent_message_chunk")
        .filter_map(|note| note["update"]["content"]["text"].as_str())
        .collect()
}

/// Waits for the session's turn to end (`state_update` `idle`).
fn ended(daemon: &mut Daemon) {
    let idle = |note: &Value| {
        note["update"]["sessionUpdate"] == "state_update" && note["update"]["state"] == "idle"
    };
    while !sent_updates(daemon).iter().any(idle) {
        daemon.notified("session/update").unwrap();
    }
}

#[test]
fn a_harness_reaches_the_clients_own_server_through_the_bridge() {
    let mut daemon = daemon();
    let info = json!({ "name": "t", "version": "0" });
    let init = json!({ "protocolVersion": 2, "capabilities": {}, "info": info });
    let answer = daemon.request("initialize", &init).unwrap();
    let mcp = &answer["result"]["capabilities"]["session"]["mcp"];
    assert_eq!(mcp["acp"], json!({}), "{answer}");
    let work = std::fs::canonicalize(daemon.home().work()).unwrap();
    let server = json!({ "type": "acp", "name": "browser", "serverId": "srv-1" });
    let new = json!({ "cwd": work.display().to_string(), "mcpServers": [server] });
    let made = daemon.request("session/new", &new).unwrap();
    let id = made["result"]["sessionId"].clone();
    assert!(id.is_string(), "{made}");

    let text = "mcp browser tools/list";
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": text }] });
    // The prompt is answered as its turn starts, before the harness calls: read from the trace.
    daemon.call("session/prompt", &prompt).unwrap();
    let asked = daemon.asked("mcp/message").unwrap();
    let params = &asked["params"];
    assert_eq!(params["serverId"], "srv-1", "{asked}");
    assert_eq!(params["method"], "tools/list", "{asked}");
    assert_eq!(params["params"], json!({}), "{asked}");
    let tools = json!({ "tools": [{ "name": "snapshot", "inputSchema": { "type": "object" } }] });
    let result = json!({ "result": tools });
    daemon.answer(&asked["id"], "mcp/message", &result).unwrap();
    ended(&mut daemon);
    let response = json!({ "jsonrpc": "2.0", "id": 1, "result": tools });
    assert_eq!(said(&daemon), format!("200 {response}"));

    // A server the client never declared is no address the harness was given.
    let prompt =
        json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "mcp files ping" }] });
    daemon.request("session/prompt", &prompt).unwrap();
    while !said(&daemon).contains("no MCP server files") {
        daemon.notified("session/update").unwrap();
    }
}

/// A chat whose client names its own server starts in a harness that takes only `stdio` ones,
/// which is given none of the bridge's: a call to that server is no server it has.
fn a_stdio_only_harness_starts_the_chat_without_the_clients_own_server(mut daemon: Daemon) {
    let info = json!({ "name": "t", "version": "0" });
    let init = json!({ "protocolVersion": 2, "capabilities": {}, "info": info });
    daemon.request("initialize", &init).unwrap();
    let work = std::fs::canonicalize(daemon.home().work()).unwrap();
    let server = json!({ "type": "acp", "name": "browser", "serverId": "srv-1" });
    let new = json!({ "cwd": work.display().to_string(), "mcpServers": [server] });
    let made = daemon.request("session/new", &new).unwrap();
    let id = made["result"]["sessionId"].clone();
    assert!(id.is_string(), "{made}");
    let prompt =
        json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "mcp browser ping" }] });
    daemon.request("session/prompt", &prompt).unwrap();
    while !said(&daemon).contains("no MCP server browser") {
        daemon.notified("session/update").unwrap();
    }
}

#[test]
fn a_v2_harness_without_http_mcp_starts_the_chat() {
    a_stdio_only_harness_starts_the_chat_without_the_clients_own_server(daemon_with(
        "FAKE_AGENT_MCP = \"stdio\"",
    ));
}

#[test]
fn a_v1_harness_without_http_mcp_starts_the_chat() {
    a_stdio_only_harness_starts_the_chat_without_the_clients_own_server(daemon_with(
        "FAKE_AGENT_ACP = \"1\", FAKE_AGENT_MCP = \"stdio\"",
    ));
}
