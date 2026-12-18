//! Black-box integration tests for `localixd mcp`: legacy and modern MCP over stdio, local file
//! and shell tools, workspace/project orientation and instructions, cancellation/timeout,
//! `--tools full` terminals, and end-to-end encrypted remote execution through the real in-process
//! Localix Code relay.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "mcp_stdio/harness.rs"]
mod harness;
#[path = "mcp_stdio/remote.rs"]
mod remote;
#[path = "mcp_stdio/workspace.rs"]
mod workspace;

use std::path::Path;
use std::time::{Duration, Instant};

use harness::McpProc;
use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

#[test]
fn local_core_tools_legacy_and_modern() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let mut mcp = McpProc::spawn(home.path(), &[]);

    assert_protocol_and_list(&mut mcp);
    assert_local_files_and_shell(&mut mcp, work.path());
}

fn assert_protocol_and_list(mcp: &mut McpProc) {
    let init = mcp.request("initialize", &json!({ "protocolVersion": "2025-11-25" }));
    assert_eq!(init["result"]["protocolVersion"], "2025-11-25");
    assert_eq!(init["result"]["serverInfo"]["name"], "localixd");
    assert!(init["result"]["capabilities"]["resources"].is_object());
    assert_eq!(
        init["result"]["capabilities"]["extensions"]["io.modelcontextprotocol/ui"]["mimeTypes"][0],
        "text/html;profile=mcp-app"
    );

    let discover = mcp.request(
        "server/discover",
        &json!({
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
            }
        }),
    );
    assert_eq!(discover["result"]["resultType"], "complete");
    assert!(discover["result"]["capabilities"]["resources"].is_object());

    let list = mcp.request("tools/list", &json!({}));
    let tools = list["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
    assert_eq!(
        names,
        vec![
            "list_computers",
            "list_projects",
            "use_workspace",
            "search_files",
            "list_directory",
            "read_file",
            "write_file",
            "edit_file",
            "shell",
            "system_info",
        ]
    );
    let shell_def = tools.iter().find(|t| t["name"] == "shell").unwrap();
    assert!(shell_def["outputSchema"].is_object());
    assert_eq!(
        shell_def["_meta"]["ui"]["resourceUri"],
        "ui://localix/terminal"
    );

    let res_list = mcp.request("resources/list", &json!({}));
    assert_eq!(
        res_list["result"]["resources"][0]["uri"],
        "ui://localix/terminal"
    );
    let ui = mcp.request("resources/read", &json!({ "uri": "ui://localix/terminal" }));
    assert!(
        ui["result"]["contents"][0]["text"]
            .as_str()
            .unwrap()
            .contains("ui/initialize")
    );
    let missing = mcp.request(
        "resources/read",
        &json!({
            "uri": "localix://file/no-such-file.txt",
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
            }
        }),
    );
    assert_eq!(missing["error"]["code"], -32602);
    assert_eq!(
        missing["error"]["data"]["uri"],
        "localix://file/no-such-file.txt"
    );
}

fn assert_local_files_and_shell(mcp: &mut McpProc, work: &Path) {
    let (computers, err) = mcp.call_tool("list_computers", &json!({}));
    assert!(!err, "{computers}");
    assert!(computers.contains("this computer"), "{computers}");

    let (info, err) = mcp.call_tool("system_info", &json!({}));
    assert!(!err, "{info}");
    assert!(info.contains("localixd:"), "{info}");

    let nested = work.join("a/b/hello.txt");
    let nested_str = nested.display().to_string();
    let (written, err) = mcp.call_tool(
        "write_file",
        &json!({ "path": nested_str, "content": "one\ntwo\nthree\ntwo\n" }),
    );
    assert!(!err, "{written}");

    let (read, err) = mcp.call_tool(
        "read_file",
        &json!({ "path": nested_str, "offset": 2, "limit": 1 }),
    );
    assert!(!err, "{read}");
    assert!(read.contains("2\ttwo"), "{read}");
    assert!(read.contains("2 more lines"), "{read}");

    let (ambiguous, err) = mcp.call_tool(
        "edit_file",
        &json!({ "path": nested_str, "old_text": "two", "new_text": "TWO" }),
    );
    assert!(err, "expected ambiguity error, got {ambiguous}");
    assert!(
        ambiguous.contains("occurs 2 times (at lines 2, 4)"),
        "{ambiguous}"
    );

    let (missed, err) = mcp.call_tool(
        "edit_file",
        &json!({ "path": nested_str, "old_text": "onx\ntwo", "new_text": "ONE\nTWO" }),
    );
    assert!(err, "expected miss error, got {missed}");
    assert!(missed.contains("Closest match"), "{missed}");

    let (edited, err) = mcp.call_tool(
        "edit_file",
        &json!({ "path": nested_str, "old_text": "one\ntwo", "new_text": "one\nTWO" }),
    );
    assert!(!err, "{edited}");
    assert_eq!(
        std::fs::read_to_string(&nested).unwrap(),
        "one\nTWO\nthree\ntwo\n"
    );

    let (dir, err) = mcp.call_tool(
        "list_directory",
        &json!({ "path": work.join("a/b").display().to_string() }),
    );
    assert!(!err, "{dir}");
    assert!(dir.contains("hello.txt"), "{dir}");

    let (sh, err) = mcp.call_tool(
        "shell",
        &json!({
            "command": "printf 'hi-from-mcp\\n'",
            "cwd": work.display().to_string(),
        }),
    );
    assert!(!err, "{sh}");
    assert!(sh.contains("Exit code: 0"), "{sh}");
    assert!(sh.contains("Wall time:"), "{sh}");
    assert!(sh.contains("hi-from-mcp"), "{sh}");
}

#[test]
fn cancel_and_timeout_stop_shell_and_local_only_hides_computers() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--local-only"]);

    let unknown = mcp.request(
        "tools/call",
        &json!({ "name": "list_computers", "arguments": {} }),
    );
    assert_eq!(unknown["error"]["code"], -32602);

    let (timed, err) = mcp.call_tool(
        "shell",
        &json!({
            "command": "sleep 30",
            "cwd": work.path().display().to_string(),
            "timeout_seconds": 1,
        }),
    );
    assert!(err, "expected timeout error, got {timed}");
    assert!(timed.contains("Timed out after:"), "{timed}");

    let started = Instant::now();
    let slow_id = mcp.start_request(
        "tools/call",
        &json!({
            "name": "shell",
            "arguments": {
                "command": "sleep 30",
                "cwd": work.path().display().to_string(),
                "timeout_seconds": 30,
            }
        }),
    );
    mcp.send_raw(&json!({
        "jsonrpc": "2.0",
        "method": "notifications/cancelled",
        "params": { "requestId": slow_id },
    }));
    let pong = mcp.request("ping", &json!({}));
    assert!(pong.get("result").is_some(), "{pong}");
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[test]
fn full_tools_expose_terminals_without_git() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().display().to_string();

    let mut mcp = McpProc::spawn(home.path(), &["--tools", "full"]);

    let unknown_git = mcp.request(
        "tools/call",
        &json!({ "name": "git_status", "arguments": { "path": root } }),
    );
    assert_eq!(unknown_git["error"]["code"], -32602);

    let (opened, err) = mcp.call_tool(
        "terminal_open",
        &json!({ "cwd": root, "command": "printf 'term-ok\\n'" }),
    );
    assert!(!err, "{opened}");
    let term_id = opened
        .lines()
        .find_map(|l| l.strip_prefix("terminal_id: "))
        .expect("terminal_id line")
        .to_owned();
    let (waited, err) = mcp.call_tool(
        "terminal_wait",
        &json!({ "terminal_id": term_id, "for": "exited", "timeout_seconds": 10 }),
    );
    assert!(!err, "{waited}");
    assert!(waited.contains("met: true"), "{waited}");

    let (read, err) = mcp.call_tool("terminal_read", &json!({ "terminal_id": term_id }));
    assert!(!err, "{read}");
    assert!(read.contains("term-ok"), "{read}");

    let snap = mcp.request(
        "tools/call",
        &json!({ "name": "terminal_snapshot", "arguments": { "terminal_id": term_id } }),
    );
    assert_eq!(snap["result"]["isError"], false, "{snap}");
    assert_eq!(snap["result"]["structuredContent"]["kind"], "terminal");
    assert_eq!(snap["result"]["structuredContent"]["exited"], true);
    assert!(snap["result"]["structuredContent"]["frame"]["lines"].is_array());

    let (closed, err) = mcp.call_tool("terminal_close", &json!({ "terminal_id": term_id }));
    assert!(!err, "{closed}");
}
