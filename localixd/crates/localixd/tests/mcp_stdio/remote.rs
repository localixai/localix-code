//! Remote E2E through the real in-process Localix Code relay (`Noise_IK`), live `access.toml`
//! enforcement, and automatic `localixd serve` startup on a fresh home folder.

use std::path::Path;
use std::time::Duration;

use localixd_conformance::issuer;
use localixd_conformance::serve::{self, Serve};
use localixd_conformance::{Home, Options, Relay};
use serde_json::json;

use crate::harness::McpProc;

#[test]
fn autostart_reaches_local_serve_without_prestart() {
    let home = Home::new();
    let mut mcp = McpProc::spawn(home.path(), &[]);
    let (info, err) = mcp.call_tool("system_info", &json!({}));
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
    serve::write_relay_by_account(&local_home, issuer.url(), &relay.url()).unwrap();
    serve::write_relay_by_account(&remote_home, issuer.url(), &relay.url()).unwrap();
    std::fs::write(remote_home.path().join("machine.name"), "prod-box\n").unwrap();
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
    let remote_file = remote_dir.path().join("remote.txt");

    let mut mcp = McpProc::spawn(local_home.path(), &[]);
    let (computers, err) = mcp.call_tool("list_computers", &json!({}));
    assert!(!err, "{computers}");
    assert!(computers.contains(&remote_id), "{computers}");

    let (written, err) = mcp.call_tool(
        "write_file",
        &json!({
            "computer": remote_id,
            "path": remote_file.display().to_string(),
            "content": "encrypted-over-relay\n",
        }),
    );
    assert!(!err, "{written}");
    assert_eq!(
        std::fs::read_to_string(&remote_file).unwrap(),
        "encrypted-over-relay\n"
    );

    let (sh, err) = mcp.call_tool(
        "shell",
        &json!({
            "computer": remote_id,
            "command": "cat remote.txt",
            "cwd": remote_dir.path().display().to_string(),
        }),
    );
    assert!(!err, "{sh}");
    assert!(sh.contains("exit code: 0"), "{sh}");
    assert!(sh.contains("encrypted-over-relay"), "{sh}");

    assert_remote_access_denial(
        bin,
        &remote_home,
        &mut mcp,
        &remote_id,
        remote_dir.path(),
        &remote_file,
    );
}

fn assert_remote_access_denial(
    bin: &Path,
    remote_home: &Home,
    mcp: &mut McpProc,
    remote_id: &str,
    remote_dir: &Path,
    remote_file: &Path,
) {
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
            "shell",
            &json!({
                "computer": remote_id,
                "command": "echo nope",
                "cwd": remote_dir.display().to_string(),
            }),
        );
        err
    });
    assert!(refused, "expected access.toml refusal on remote shell");

    let (still_read, err) = mcp.call_tool(
        "read_file",
        &json!({
            "computer": remote_id,
            "path": remote_file.display().to_string(),
        }),
    );
    assert!(!err, "read_file should still work: {still_read}");
    assert!(still_read.contains("encrypted-over-relay"), "{still_read}");
}
