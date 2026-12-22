//! `--tools full` integration tests for `localixd mcp`: verifies `terminal`, app-only
//! `terminal_snapshot`, and `ui://localix/terminal` MCP App linkage.

use std::path::Path;

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

use crate::harness::McpProc;

#[test]
fn full_tools_expose_terminal_and_mcp_app_ui() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().display().to_string();

    let mut mcp = McpProc::spawn(home.path(), &["--tools", "full"]);
    assert_full_protocol_and_ui(&mut mcp);
    assert_terminal_lifecycle(&mut mcp, &root);
}

fn assert_full_protocol_and_ui(mcp: &mut McpProc) {
    let init = mcp.request("initialize", &json!({ "protocolVersion": "2025-11-25" }));
    assert_eq!(
        init["result"]["capabilities"]["extensions"]["io.modelcontextprotocol/ui"]["mimeTypes"][0],
        "text/html;profile=mcp-app"
    );

    let list = mcp.request("tools/list", &json!({}));
    let tools = list["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
    assert_eq!(
        names,
        vec![
            "workspace",
            "bash",
            "apply_patch",
            "jobs",
            "terminal",
            "terminal_snapshot",
        ]
    );
    assert!(
        tools
            .iter()
            .find(|t| t["name"] == "bash")
            .unwrap()
            .get("_meta")
            .is_none()
    );
    assert_eq!(
        tools.iter().find(|t| t["name"] == "terminal").unwrap()["_meta"]["ui"]["resourceUri"],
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
}

fn assert_terminal_lifecycle(mcp: &mut McpProc, root: &str) {
    let (opened, err) = mcp.call_tool(
        "terminal",
        &json!({ "action": "open", "workdir": root, "command": "printf 'term-ok\\n'" }),
    );
    assert!(!err, "{opened}");
    let term_id = opened
        .lines()
        .find_map(|l| l.strip_prefix("terminal_id: "))
        .expect("terminal_id line")
        .to_owned();
    let (waited, err) = mcp.call_tool(
        "terminal",
        &json!({ "action": "wait", "terminal_id": term_id, "for": "exited", "timeout_seconds": 10 }),
    );
    assert!(!err, "{waited}");
    assert!(waited.contains("met: true"), "{waited}");

    let (read, err) = mcp.call_tool(
        "terminal",
        &json!({ "action": "read", "terminal_id": term_id }),
    );
    assert!(!err, "{read}");
    assert!(read.contains("term-ok"), "{read}");
    let view = mcp.request(
        "tools/call",
        &json!({
            "name": "terminal",
            "arguments": { "action": "read", "terminal_id": term_id },
        }),
    );
    // The view shows an ended terminal as ended, with no field that types into nothing.
    assert_eq!(
        view["result"]["structuredContent"]["exited"], true,
        "{view}"
    );

    let snap = mcp.request(
        "tools/call",
        &json!({ "name": "terminal_snapshot", "arguments": { "terminal_id": term_id } }),
    );
    assert_eq!(snap["result"]["isError"], false, "{snap}");
    assert_eq!(snap["result"]["structuredContent"]["kind"], "terminal");
    assert_eq!(snap["result"]["structuredContent"]["exited"], true);
    assert!(snap["result"]["structuredContent"]["frame"]["lines"].is_array());

    let (closed, err) = mcp.call_tool(
        "terminal",
        &json!({ "action": "close", "terminal_id": term_id }),
    );
    assert!(!err, "{closed}");
}
