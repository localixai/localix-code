//! Black-box integration tests for `localixd mcp`: compact 5-tool catalog (`workspace`, `bash`,
//! `apply_patch`, `jobs`, plus `terminal` + app-only `terminal_snapshot` in `--tools full`),
//! MCP App strictly gated to `terminal`/`Full`, legacy and modern MCP over stdio, cancellation,
//! background jobs & monitors, and end-to-end encrypted remote execution through the real relay.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[cfg(unix)]
#[path = "mcp_stdio/answers.rs"]
mod answers;
#[path = "mcp_stdio/failures.rs"]
mod failures;
#[path = "mcp_stdio/full.rs"]
mod full;
#[path = "mcp_stdio/harness.rs"]
mod harness;
#[cfg(unix)]
#[path = "mcp_stdio/moves.rs"]
mod moves;
#[path = "mcp_stdio/remote.rs"]
mod remote;
#[cfg(unix)]
#[path = "mcp_stdio/swaps.rs"]
mod swaps;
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

    assert_core_protocol_and_list(&mut mcp);
    assert_local_patch_bash_and_jobs(&mut mcp, work.path());
}

fn assert_core_protocol_and_list(mcp: &mut McpProc) {
    let init = mcp.request("initialize", &json!({ "protocolVersion": "2025-11-25" }));
    assert_eq!(init["result"]["protocolVersion"], "2025-11-25");
    assert_eq!(init["result"]["serverInfo"]["name"], "localixd");
    assert!(init["result"]["capabilities"]["resources"].is_object());
    assert!(init["result"]["capabilities"].get("extensions").is_none());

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
    assert!(
        discover["result"]["capabilities"]
            .get("extensions")
            .is_none()
    );

    let list = mcp.request("tools/list", &json!({}));
    let tools = list["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
    assert_eq!(names, vec!["workspace", "bash", "apply_patch", "jobs"]);
    let bash_def = tools.iter().find(|t| t["name"] == "bash").unwrap();
    assert!(bash_def["outputSchema"].is_object());
    assert!(bash_def.get("_meta").is_none());

    let res_list = mcp.request("resources/list", &json!({}));
    assert_eq!(res_list["result"]["resources"], json!([]));
    let ui_missing = mcp.request(
        "resources/read",
        &json!({
            "uri": "ui://localix/terminal",
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
            }
        }),
    );
    assert_eq!(ui_missing["error"]["code"], -32602);
    let file_missing = mcp.request(
        "resources/read",
        &json!({
            "uri": "localix://file/no-such-file.txt",
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
            }
        }),
    );
    assert_eq!(file_missing["error"]["code"], -32602);
    assert_eq!(
        file_missing["error"]["data"]["uri"],
        "localix://file/no-such-file.txt"
    );
}

fn assert_local_patch_bash_and_jobs(mcp: &mut McpProc, work: &Path) {
    let (computers, err) = mcp.call_tool("workspace", &json!({ "action": "computers" }));
    assert!(!err, "{computers}");
    assert!(computers.contains("this computer"), "{computers}");

    let (info, err) = mcp.call_tool("workspace", &json!({ "action": "info" }));
    assert!(!err, "{info}");
    assert!(info.contains("localixd:"), "{info}");

    let root = work.canonicalize().unwrap();
    let (ws, err) = mcp.call_tool(
        "workspace",
        &json!({ "action": "use", "path": root.display().to_string() }),
    );
    assert!(!err, "{ws}");

    let add_patch = "\
*** Begin Patch
*** Add File: a/b/hello.txt
+one
+two
+three
*** End Patch
";
    let (added, err) = mcp.call_tool("apply_patch", &json!({ "patch": add_patch }));
    assert!(!err, "{added}");
    assert!(added.contains("A a/b/hello.txt"), "{added}");

    let bad_patch = "\
*** Begin Patch
*** Update File: a/b/hello.txt
@@
-nonexistent
+NOPE
*** End Patch
";
    let (missed, err) = mcp.call_tool("apply_patch", &json!({ "patch": bad_patch }));
    assert!(err, "expected mismatch error, got {missed}");
    assert!(missed.contains("a/b/hello.txt"), "{missed}");

    let update_patch = "\
*** Begin Patch
*** Update File: a/b/hello.txt
*** Move to: a/b/moved.txt
@@
 one
-two
+TWO
 three
*** End Patch
";
    let (updated, err) = mcp.call_tool("apply_patch", &json!({ "patch": update_patch }));
    assert!(!err, "{updated}");
    assert!(updated.contains("D a/b/hello.txt"), "{updated}");
    assert!(updated.contains("A a/b/moved.txt"), "{updated}");
    assert!(!root.join("a/b/hello.txt").exists());
    assert_eq!(
        std::fs::read_to_string(root.join("a/b/moved.txt")).unwrap(),
        "one\nTWO\nthree\n"
    );

    let (sh, err) = mcp.call_tool("bash", &json!({ "command": "cat a/b/moved.txt" }));
    assert!(!err, "{sh}");
    assert!(sh.contains("Exit code: 0"), "{sh}");
    assert!(sh.contains("TWO"), "{sh}");

    assert_background_jobs_and_monitor(mcp, &root);
}

fn assert_background_jobs_and_monitor(mcp: &mut McpProc, root: &Path) {
    let (bg, err) = mcp.call_tool(
        "bash",
        &json!({
            "command": "printf 'bg-step-1\\n'; sleep 0.2; printf 'bg-done\\n'",
            "run_in_background": true,
            "description": "smoke bg job",
        }),
    );
    assert!(!err, "{bg}");
    let job_id = bg
        .lines()
        .find_map(|line| line.strip_prefix("job_id: "))
        .expect("job_id line")
        .to_owned();

    let (listed, err) = mcp.call_tool("jobs", &json!({ "action": "list" }));
    assert!(!err, "{listed}");
    assert!(listed.contains(&job_id), "{listed}");

    let (waited, err) = mcp.call_tool(
        "jobs",
        &json!({ "action": "wait", "job_id": job_id, "timeout_seconds": 10 }),
    );
    assert!(!err, "{waited}");
    assert!(waited.contains("exited (0)"), "{waited}");
    assert!(waited.contains("bg-done"), "{waited}");

    let (read, err) = mcp.call_tool("jobs", &json!({ "action": "read", "job_id": job_id }));
    assert!(!err, "{read}");
    assert!(read.contains("bg-done"), "{read}");

    let (stopped, err) = mcp.call_tool("jobs", &json!({ "action": "stop", "job_id": job_id }));
    assert!(!err, "{stopped}");

    let flag = root.join("mon.flag");
    let (mon, err) = mcp.call_tool(
        "jobs",
        &json!({
            "action": "monitor",
            "command": format!(
                "if [ -f '{0}' ]; then echo ready; exit 0; else touch '{0}'; exit 1; fi",
                flag.display()
            ),
            "every_seconds": 1,
            "timeout_seconds": 10,
        }),
    );
    assert!(!err, "{mon}");
    assert!(mon.contains("met after 2 check(s)"), "{mon}");
    assert!(mon.contains("ready"), "{mon}");
}

#[test]
fn cancel_and_timeout_stop_bash_and_local_only_hides_computers() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--local-only"]);

    let (denied_computers, err) = mcp.call_tool("workspace", &json!({ "action": "computers" }));
    assert!(err, "expected local-only refusal, got {denied_computers}");

    let (timed, err) = mcp.call_tool(
        "bash",
        &json!({
            "command": "sleep 30",
            "workdir": work.path().display().to_string(),
            "timeout_seconds": 1,
        }),
    );
    assert!(err, "expected timeout error, got {timed}");
    assert!(timed.contains("Timed out after:"), "{timed}");

    let started = Instant::now();
    let slow_id = mcp.start_request(
        "tools/call",
        &json!({
            "name": "bash",
            "arguments": {
                "command": "sleep 30",
                "workdir": work.path().display().to_string(),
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
