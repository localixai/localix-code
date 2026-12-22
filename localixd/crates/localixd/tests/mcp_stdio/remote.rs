//! Remote E2E through the real in-process Localix Code relay (`Noise_IK`), remote
//! `workspace` context & per-computer `cwd` isolation, live `access.toml` enforcement, and
//! automatic `localixd serve` startup on a fresh home folder.

use std::path::Path;
use std::time::Duration;

use localixd_conformance::issuer;
use localixd_conformance::serve::{self, Admission, Linked, Serve};
use localixd_conformance::{Home, Options, Relay};
use serde_json::json;

use crate::harness::McpProc;

#[test]
fn autostart_reaches_local_serve_without_prestart() {
    let home = Home::new();
    let mut mcp = McpProc::spawn(home.path(), &[]);
    let (info, err) = mcp.call_tool("workspace", &json!({ "action": "info" }));
    assert!(!err, "{info}");
    assert!(info.contains("localixd:"), "{info}");
    let stop = serve::run(Path::new(env!("CARGO_BIN_EXE_localixd")), &home, &["stop"]).unwrap();
    assert_eq!(stop.code, Some(0), "{stop:?}");
}

#[test]
fn remote_machine_e2e_and_access_control_through_relay() {
    let bin = Path::new(env!("CARGO_BIN_EXE_localixd"));
    let issuer = issuer::serve(Duration::from_secs(5)).unwrap();
    let relay = Relay::start(&Options::new(issuer.url())).unwrap();

    let local_home = Home::new();
    let remote_home = Home::new();
    let linked = Linked::by(Admission::Account);
    serve::write_relay(&local_home, issuer.url(), &relay.url(), &linked).unwrap();
    serve::write_relay(&remote_home, issuer.url(), &relay.url(), &linked).unwrap();
    let _local_serve = Serve::start(bin, &local_home).unwrap();
    let _remote_serve = Serve::start(bin, &remote_home).unwrap();
    serve::sign_in(bin, &local_home, &issuer).unwrap();
    serve::sign_in(bin, &remote_home, &issuer).unwrap();
    relay.wait_link(2, Duration::from_secs(20)).unwrap();

    let remote_id = localixd::identity::read_device(remote_home.path())
        .unwrap()
        .unwrap()
        .id();
    let remote_dir = tempfile::tempdir().unwrap();
    let local_dir = tempfile::tempdir().unwrap();
    std::fs::write(remote_dir.path().join("AGENTS.md"), "Remote prod rule.\n").unwrap();
    std::fs::write(local_dir.path().join("local.txt"), "local-only\n").unwrap();
    let remote_file = remote_dir.path().join("remote.txt");

    let mut mcp = McpProc::spawn(local_home.path(), &[]);
    let (computers, err) = mcp.call_tool("workspace", &json!({ "action": "computers" }));
    assert!(!err, "{computers}");
    assert!(computers.contains(&remote_id), "{computers}");

    let (ws, err) = mcp.call_tool(
        "workspace",
        &json!({
            "action": "use",
            "computer": remote_id,
            "path": remote_dir.path().display().to_string(),
        }),
    );
    assert!(!err, "{ws}");
    assert!(ws.contains("[remote]"), "{ws}");
    assert!(ws.contains("Remote prod rule."), "{ws}");

    let add = "\
*** Begin Patch
*** Add File: remote.txt
+encrypted-over-relay
*** End Patch
";
    let (written, err) = mcp.call_tool("apply_patch", &json!({ "patch": add }));
    assert!(!err, "{written}");
    assert!(written.contains("A remote.txt"), "{written}");
    assert_eq!(
        std::fs::read_to_string(&remote_file).unwrap(),
        "encrypted-over-relay\n"
    );

    // One-off call on `local` does not switch the active computer or clobber remote cwd.
    let (local_read, err) = mcp.call_tool(
        "bash",
        &json!({
            "computer": "local",
            "workdir": local_dir.path().display().to_string(),
            "command": "cat local.txt",
        }),
    );
    assert!(!err, "{local_read}");
    assert!(local_read.contains("local-only"), "{local_read}");

    let (sh, err) = mcp.call_tool("bash", &json!({ "command": "cat remote.txt" }));
    assert!(!err, "{sh}");
    assert!(sh.contains("Exit code: 0"), "{sh}");
    assert!(sh.contains("encrypted-over-relay"), "{sh}");

    assert_remote_access_denial(bin, &remote_home, &mut mcp, &remote_id);
}

fn assert_remote_access_denial(bin: &Path, remote_home: &Home, mcp: &mut McpProc, remote_id: &str) {
    let access_path = remote_home.path().join("access.toml");
    let access = std::fs::read_to_string(&access_path).unwrap();
    let acct_id = access
        .lines()
        .find_map(|line| {
            line.trim()
                .strip_prefix("[devices.")
                .and_then(|rest| rest.strip_suffix(']'))
                .filter(|id| id.starts_with("acct-"))
                .map(str::to_owned)
        })
        .unwrap_or_else(|| panic!("no acct-* device in {access}"));
    let denied = serve::run(
        bin,
        remote_home,
        &["devices", "deny", &acct_id, "terminals.shell"],
    )
    .unwrap();
    assert_eq!(denied.code, Some(0), "{denied:?}");

    let refused = serve::eventually(Duration::from_secs(5), || {
        let (_text, err) = mcp.call_tool(
            "bash",
            &json!({
                "computer": remote_id,
                "command": "echo nope",
            }),
        );
        err
    });
    assert!(refused, "expected access.toml refusal on remote bash");

    // File resource read stays allowed when only terminals.shell is denied.
    let res = mcp.request(
        "resources/read",
        &json!({ "uri": "localix://file/remote.txt" }),
    );
    assert_eq!(
        res["result"]["contents"][0]["text"], "encrypted-over-relay\n",
        "{res}"
    );
}
