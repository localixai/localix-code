//! The pipe to localixd: only JSON passes, one message a line, both ways, and it ends with its child.

use super::*;
use std::sync::mpsc::sync_channel;
use std::time::Duration;

#[test]
fn only_json_passes_and_on_one_line() {
    assert_eq!(checked(""), None);
    assert_eq!(checked("alert(1)"), None);
    assert_eq!(checked(" {\"a\":\n 1} ").as_deref(), Some("{\"a\":1}"));
}

/// `cat` stands in for localixd: `cat acp` would fail, so a script echoes its stdin back.
#[test]
fn a_message_goes_out_and_comes_back() {
    let dir = std::env::temp_dir().join(format!("acpui-agent-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("fake-localixd");
    std::fs::write(
        &script,
        "#!/bin/sh\n[ \"$1\" = acp ] || exit 3\necho 'not json'\nexec cat\n",
    )
    .unwrap();
    let mut perms = std::fs::metadata(&script).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
    std::fs::set_permissions(&script, perms).unwrap();

    let (tx, rx) = sync_channel(8);
    let agent = Pipe::start(script.as_os_str(), &dir, None, move |said| {
        let _ = tx.send(said);
    })
    .unwrap();
    agent.send("{\"jsonrpc\":\"2.0\",\"id\":1}").unwrap();
    assert!(agent.send("nope").is_err());
    let said = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        said,
        Said::Message("{\"id\":1,\"jsonrpc\":\"2.0\"}".to_owned())
    );
    drop(agent);
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(5)).unwrap(),
        Said::Closed
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

/// localixd runs on the login shell's `PATH` the app learnt: the agents it starts (codex, gemini…)
/// are found where the person's shell finds them, not on the app's system-only `PATH`.
#[test]
fn localixd_runs_on_the_path_it_is_given() {
    let dir = std::env::temp_dir().join(format!("acpui-path-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("fake-localixd");
    std::fs::write(
        &script,
        "#!/bin/sh\nprintf '{\"path\":\"%s\"}\\n' \"$PATH\"\nexec /bin/cat\n",
    )
    .unwrap();
    let mut perms = std::fs::metadata(&script).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
    std::fs::set_permissions(&script, perms).unwrap();

    let (tx, rx) = sync_channel(8);
    let path = std::ffi::OsString::from("/opt/agents/bin:/usr/bin:/bin");
    let agent = Pipe::start(
        script.as_os_str(),
        &dir,
        Some(path.as_os_str()),
        move |said| {
            let _ = tx.send(said);
        },
    )
    .unwrap();
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(5)).unwrap(),
        Said::Message("{\"path\":\"/opt/agents/bin:/usr/bin:/bin\"}".to_owned())
    );
    drop(agent);
    std::fs::remove_dir_all(&dir).unwrap();
}
