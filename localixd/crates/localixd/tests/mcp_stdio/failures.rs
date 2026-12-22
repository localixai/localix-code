//! What `localixd mcp` answers when a patch cannot be finished or a command is killed, against a
//! running daemon.

use std::path::Path;

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::{Value, json};

use crate::harness::McpProc;

#[cfg(unix)]
#[test]
fn a_move_into_a_folder_that_takes_no_file_leaves_the_file_where_it_was() {
    use std::fs::{Permissions, read_to_string, set_permissions};
    use std::os::unix::fs::PermissionsExt as _;

    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    std::fs::write(root.join("a.txt"), "one\n").unwrap();
    std::fs::create_dir(root.join("locked")).unwrap();
    set_permissions(root.join("locked"), Permissions::from_mode(0o555)).unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--cwd", &root.display().to_string()]);

    for to in ["locked/a.txt", "locked/new/a.txt"] {
        let patch = format!(
            "*** Begin Patch\n*** Add File: made.txt\n+made\n*** Update File: a.txt\n*** Move \
             to: {to}\n*** End Patch\n"
        );
        let (said, failed) = mcp.call_tool("apply_patch", &json!({ "patch": patch }));
        assert!(failed, "{said}");
        assert_eq!(
            read_to_string(root.join("a.txt")).unwrap(),
            "one\n",
            "{said}"
        );
        assert!(said.contains(&format!("`{to}`")), "{said}");
        assert!(said.contains("Nothing was changed before that."), "{said}");
        assert!(!root.join("made.txt").exists(), "{said}");
    }
    set_permissions(root.join("locked"), Permissions::from_mode(0o755)).unwrap();
}

#[cfg(unix)]
#[test]
fn a_moved_script_still_runs() {
    use std::fs::{Permissions, metadata, set_permissions};
    use std::os::unix::fs::PermissionsExt as _;

    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    let mode = |name: &str| metadata(root.join(name)).unwrap().permissions().mode() & 0o777;
    let mut mcp = McpProc::spawn(home.path(), &["--cwd", &root.display().to_string()]);

    for (from, to, mode_of) in [
        ("run.sh", "bin/deep/run.sh", 0o755),
        ("here.sh", "there.sh", 0o700),
        ("key.txt", "kept/key.txt", 0o600),
    ] {
        std::fs::write(root.join(from), "#!/bin/sh\necho old\n").unwrap();
        set_permissions(root.join(from), Permissions::from_mode(mode_of)).unwrap();
        let patch = format!(
            "*** Begin Patch\n*** Update File: {from}\n*** Move to: {to}\n@@\n #!/bin/sh\n\
             -echo old\n+echo new\n*** End Patch\n"
        );
        let (said, failed) = mcp.call_tool("apply_patch", &json!({ "patch": patch }));
        assert!(!failed, "{said}");
        assert_eq!(
            std::fs::read_to_string(root.join(to)).unwrap(),
            "#!/bin/sh\necho new\n"
        );
        assert_eq!(mode(to), mode_of, "{to}");
        assert!(!root.join(from).exists());
    }
}

#[cfg(unix)]
#[test]
fn a_machines_failure_is_said_in_its_words() {
    use std::fs::{Permissions, set_permissions};
    use std::os::unix::fs::PermissionsExt as _;

    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    std::fs::create_dir(root.join("locked")).unwrap();
    set_permissions(root.join("locked"), Permissions::from_mode(0o555)).unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--cwd", &root.display().to_string()]);

    let patch = "*** Begin Patch\n*** Add File: locked/a.txt\n+one\n*** End Patch\n";
    let (said, failed) = mcp.call_tool("apply_patch", &json!({ "patch": patch }));
    set_permissions(root.join("locked"), Permissions::from_mode(0o755)).unwrap();
    assert!(failed, "{said}");
    assert!(said.contains("Permission denied"), "{said}");
}

#[cfg(unix)]
#[test]
fn a_command_killed_by_a_signal_is_no_success() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let mut mcp = McpProc::spawn(home.path(), &[]);
    let killed = json!({ "command": "echo half; kill -9 $$" });

    let bash = mcp.request(
        "tools/call",
        &json!({ "name": "bash", "arguments": killed }),
    );
    let said = bash["result"]["content"][0]["text"].as_str().unwrap();
    assert!(said.contains("Killed by signal: 9"), "{said}");
    assert!(!said.contains("Exit code"), "{said}");
    assert!(said.contains("half"), "{said}");
    assert_eq!(bash["result"]["isError"], true, "{bash}");
    assert_eq!(bash["result"]["structuredContent"]["status"], "signalled");
    assert_eq!(
        bash["result"]["structuredContent"]["exit_code"],
        Value::Null
    );

    let (started, _) = mcp.call_tool(
        "bash",
        &json!({ "command": "kill -9 $$", "run_in_background": true }),
    );
    let job = started
        .lines()
        .find_map(|line| line.strip_prefix("job_id: "));
    let (waited, _) = mcp.call_tool(
        "jobs",
        &json!({ "action": "wait", "job_id": job.unwrap(), "timeout_seconds": 10 }),
    );
    assert!(waited.contains("status: signalled (9)"), "{waited}");

    let (monitor, failed) = mcp.call_tool(
        "jobs",
        &json!({
            "action": "monitor", "command": "kill -9 $$",
            "every_seconds": 1, "timeout_seconds": 1,
        }),
    );
    assert!(failed, "{monitor}");
    assert!(!monitor.contains("met after"), "{monitor}");
    assert!(
        monitor.contains("Last check killed by signal: 9"),
        "{monitor}"
    );
}
