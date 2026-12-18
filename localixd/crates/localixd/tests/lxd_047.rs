//! End-to-end regressions for LXD-047:
//! 1. A daemon started with a bare system `PATH` (as by a browser native messaging host) loads
//!    the user's interactive login-shell `PATH` and environment, finds harnesses configured there,
//!    and reports any harness whose executable is still absent as `missing`.
//! 2. A v1 client driving `localixd acp` receives `-32002` promptly from `session/load` both for
//!    unknown sessions and when the v1 harness itself rejects a known session, while subsequent
//!    requests on the same connection (`session/list`) keep answering.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::process::Stdio;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_conformance::Home;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::process::Command;

const WITHIN: Duration = Duration::from_secs(20);

fn daemon(home: &Home, command: &str) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_localixd"));
    cmd.arg(command)
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "info")
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .kill_on_drop(true);
    cmd
}

async fn wait_listening(child: &mut tokio::process::Child) {
    let stderr = child.stderr.take().unwrap();
    let mut lines = BufReader::new(stderr).lines();
    tokio::time::timeout(WITHIN, async {
        while let Some(line) = lines.next_line().await.unwrap() {
            if line.contains("\"socket.listening\"") {
                return;
            }
        }
        panic!("serve ended before logging socket.listening");
    })
    .await
    .unwrap();
    // Keep draining stderr so the pipe never fills and stalls `serve`.
    tokio::spawn(async move { while lines.next_line().await.ok().flatten().is_some() {} });
}

async fn answer_to(lines: &mut localixd_transport::LineStream, id: u64) -> Value {
    loop {
        let line = tokio::time::timeout(WITHIN, lines.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        let message: Value = serde_json::from_str(&line).unwrap();
        if message["id"] == id {
            return message;
        }
    }
}

async fn stop_serve(mut child: tokio::process::Child) {
    localixd_conformance::ending::ask_to_end(child.id().unwrap()).unwrap();
    let status = tokio::time::timeout(WITHIN, child.wait())
        .await
        .unwrap()
        .unwrap();
    assert!(status.success(), "{status:?}");
}

#[cfg(unix)]
fn write_interactive_shell_fixture(home: &Home) -> (tempfile::TempDir, std::path::PathBuf) {
    use std::os::unix::fs::{PermissionsExt as _, symlink};

    let user_home = tempfile::tempdir().unwrap();
    let rc_bin = user_home.path().join("rc-bin");
    std::fs::create_dir_all(&rc_bin).unwrap();
    symlink(localixd_conformance::fake_agent(), rc_bin.join("rc-agent")).unwrap();

    let fake_zsh = user_home.path().join("zsh");
    let start = localixd_os::LOGIN_ENV_START;
    let end = localixd_os::LOGIN_ENV_END;
    let script = format!(
        "#!/bin/sh\n\
         for a in \"$@\"; do\n\
           if [ \"$a\" = \"-i\" ]; then\n\
             printf '{start}\\000PATH={}:/usr/bin:/bin\\000FROM_INTERACTIVE_RC=yes\\000{end}\\000'\n\
             exit 0\n\
           fi\n\
         done\n\
         printf '{start}\\000PATH=/usr/bin:/bin\\000{end}\\000'\n",
        rc_bin.display()
    );
    std::fs::write(&fake_zsh, script).unwrap();
    std::fs::set_permissions(&fake_zsh, std::fs::Permissions::from_mode(0o755)).unwrap();

    let harnesses = "default = \"via-rc\"\n\n\
        [[harness]]\nid = \"via-rc\"\nname = \"Via RC\"\nargv = [\"rc-agent\"]\n\n\
        [[harness]]\nid = \"missing-bin\"\nname = \"Missing Bin\"\n\
        argv = [\"localixd-missing-runtime-xyz\", \"serve\"]\n";
    std::fs::write(home.path().join("harnesses.toml"), harnesses).unwrap();
    (user_home, fake_zsh)
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn bare_path_daemon_loads_interactive_login_shell_and_marks_missing_executables() {
    let home = Home::new();
    let (user_home, fake_zsh) = write_interactive_shell_fixture(&home);

    let mut serve = Command::new(env!("CARGO_BIN_EXE_localixd"));
    serve
        .arg("serve")
        .env_clear()
        .env("HOME", user_home.path())
        .env("SHELL", &fake_zsh)
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "info")
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut serve = serve.spawn().unwrap();
    wait_listening(&mut serve).await;

    let socket = home.path().join("daemon.sock");
    let (mut to_daemon, mut from_daemon) =
        localixd_transport::Socket::connect(&socket, localixd_transport::CLIENT_MESSAGE_BYTES)
            .await
            .unwrap();
    let init = json!({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {
            "protocolVersion": 2,
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
            "info": { "name": "lxd-047", "version": "0" }
        }
    });
    to_daemon.send(init.to_string()).await.unwrap();
    let answer = answer_to(&mut from_daemon, 1).await;
    let harnesses = answer["result"]["_meta"]["ai.localix/daemon"]["harnesses"]
        .as_array()
        .unwrap();
    let state_of = |id: &str| {
        harnesses
            .iter()
            .find(|h| h["id"] == id)
            .and_then(|h| h["state"].as_str())
    };
    assert_eq!(state_of("via-rc"), Some("ready"), "{answer}");
    assert_eq!(state_of("missing-bin"), Some("missing"), "{answer}");

    let new_req = json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/new",
        "params": { "cwd": home.work().display().to_string(), "mcpServers": [] }
    });
    to_daemon.send(new_req.to_string()).await.unwrap();
    let created = answer_to(&mut from_daemon, 2).await;
    assert!(
        created["result"]["sessionId"].as_str().is_some(),
        "harness on interactive PATH must launch: {created}"
    );
    stop_serve(serve).await;
}

/// Sends v1 JSON-RPC lines to `localixd acp`. When `eof_early` is true, closes stdin at once
/// (matching `printf ... | localixd acp`); otherwise keeps stdin open until every request answers.
async fn run_v1_acp(home: &Home, lines: &[Value], eof_early: bool) -> Vec<Value> {
    let mut child = daemon(home, "acp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    for line in lines {
        stdin
            .write_all(format!("{line}\n").as_bytes())
            .await
            .unwrap();
    }
    let mut stdin = if eof_early {
        drop(stdin);
        None
    } else {
        Some(stdin)
    };
    let mut stdout = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut replies = Vec::new();
    tokio::time::timeout(WITHIN, async {
        while let Some(line) = stdout.next_line().await.unwrap() {
            if let Ok(msg) = serde_json::from_str::<Value>(&line)
                && msg.get("id").is_some()
            {
                replies.push(msg);
                if !eof_early && replies.len() == lines.len() {
                    stdin.take();
                }
            }
        }
    })
    .await
    .unwrap();
    let status = tokio::time::timeout(WITHIN, child.wait())
        .await
        .unwrap()
        .unwrap();
    assert!(status.success(), "{status:?}");
    replies
}

fn write_v1_harness(home: &Home) -> std::path::PathBuf {
    let state = home.path().join("fake-v1-state.json");
    let fake = Value::from(localixd_conformance::fake_agent().display().to_string());
    let state_toml = Value::from(state.display().to_string());
    let harnesses = format!(
        "default = \"fake\"\n\n[[harness]]\nid = \"fake\"\nname = \"Fake\"\n\
         argv = [{fake}]\n[harness.env]\nFAKE_AGENT_ACP = \"1\"\nFAKE_AGENT_STATE = {state_toml}\n"
    );
    std::fs::write(home.path().join("harnesses.toml"), harnesses).unwrap();
    state
}

fn v1_load(id: u64, session_id: &str, cwd: &str) -> Value {
    json!({
        "jsonrpc": "2.0", "id": id, "method": "session/load",
        "params": { "sessionId": session_id, "cwd": cwd, "mcpServers": [] }
    })
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn v1_session_load_errors_reach_client_without_hanging() {
    let home = Home::new();
    let state = write_v1_harness(&home);
    let mut serve = daemon(&home, "serve")
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    wait_listening(&mut serve).await;

    let cwd = home.work().display().to_string();
    let init = json!({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": { "protocolVersion": 1, "clientCapabilities": {} }
    });

    // 1. Unknown session id returns `-32002`, and create + prompt a real v1 session.
    let replies = run_v1_acp(
        &home,
        &[
            init.clone(),
            v1_load(2, "does-not-exist", &cwd),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "session/new",
                "params": { "cwd": cwd, "mcpServers": [] } }),
        ],
        true,
    )
    .await;
    assert_eq!(
        replies.iter().find(|m| m["id"] == 2).unwrap()["error"]["code"],
        -32002
    );
    let session_id = replies.iter().find(|m| m["id"] == 3).unwrap()["result"]["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();
    let prompted = run_v1_acp(
        &home,
        &[
            init.clone(),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
                "params": { "sessionId": session_id, "prompt": [{ "type": "text", "text": "hi" }] } }),
        ],
        false,
    )
    .await;
    assert_eq!(
        prompted.iter().find(|m| m["id"] == 2).unwrap()["result"]["stopReason"],
        "end_turn"
    );

    // 2. Restart `serve` after wiping the harness's state so `daemon.db` routes `session/load` to
    //    the v1 harness, which answers `-32002`, while `session/list` still answers.
    stop_serve(serve).await;
    let _ = std::fs::remove_file(&state);
    let mut serve = daemon(&home, "serve")
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    wait_listening(&mut serve).await;

    let replies = run_v1_acp(
        &home,
        &[
            init,
            v1_load(2, &session_id, &cwd),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "session/list", "params": {} }),
        ],
        true,
    )
    .await;
    let missing = replies.iter().find(|m| m["id"] == 2).unwrap();
    assert_eq!(missing["error"]["code"], -32002, "{missing}");
    let listed = replies.iter().find(|m| m["id"] == 3).unwrap();
    assert!(listed["result"]["sessions"].is_array(), "{listed}");
    stop_serve(serve).await;
}
