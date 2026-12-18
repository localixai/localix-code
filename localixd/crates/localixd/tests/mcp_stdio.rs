//! Black-box integration tests for `localixd mcp`: legacy and modern MCP over stdio, local file
//! and shell tools, cancellation/timeout, `--tools full` terminals and git, and end-to-end
//! encrypted remote execution through the real in-process Localix Code relay.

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

use std::path::Path;
use std::process::Command;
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

    let list = mcp.request("tools/list", &json!({}));
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(
        names,
        vec![
            "list_computers",
            "shell",
            "read_file",
            "write_file",
            "edit_file",
            "list_directory",
            "system_info",
        ]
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
        &json!({ "path": nested_str, "content": "one\ntwo\nthree\n" }),
    );
    assert!(!err, "{written}");

    let (read, err) = mcp.call_tool(
        "read_file",
        &json!({ "path": nested_str, "offset": 2, "limit": 1 }),
    );
    assert!(!err, "{read}");
    assert!(read.contains("2\ttwo"), "{read}");
    assert!(read.contains("1 more lines"), "{read}");

    let (edited, err) = mcp.call_tool(
        "edit_file",
        &json!({ "path": nested_str, "old_text": "two", "new_text": "TWO" }),
    );
    assert!(!err, "{edited}");
    assert_eq!(
        std::fs::read_to_string(&nested).unwrap(),
        "one\nTWO\nthree\n"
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
    assert!(sh.contains("exit code: 0"), "{sh}");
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
    assert!(timed.contains("timed out"), "{timed}");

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
fn full_tools_expose_terminals_and_git() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let repo = tempfile::tempdir().unwrap();
    let root = repo.path().display().to_string();
    let run_git = |args: &[&str]| {
        let out = Command::new("git")
            .args(args)
            .current_dir(repo.path())
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.com")
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.com")
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
    };
    run_git(&["init", "-q"]);
    std::fs::write(repo.path().join("f.txt"), "hello\n").unwrap();
    run_git(&["add", "f.txt"]);
    run_git(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.path().join("f.txt"), "hello world\n").unwrap();

    let mut mcp = McpProc::spawn(home.path(), &["--tools", "full"]);

    let (status, err) = mcp.call_tool("git_status", &json!({ "path": root }));
    assert!(!err, "{status}");
    assert!(status.contains("f.txt"), "{status}");

    let (diff, err) = mcp.call_tool("git_diff", &json!({ "path": root }));
    assert!(!err, "{diff}");
    assert!(diff.contains("+hello world"), "{diff}");

    let (log, err) = mcp.call_tool("git_log", &json!({ "path": root, "limit": 5 }));
    assert!(!err, "{log}");
    assert!(log.contains("initial"), "{log}");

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

    let (closed, err) = mcp.call_tool("terminal_close", &json!({ "terminal_id": term_id }));
    assert!(!err, "{closed}");
}
