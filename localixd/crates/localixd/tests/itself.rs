//! `localixd serve` saying what it is and restarting itself, as a person's client asks it on the
//! socket: `_ai.localix/daemon/info` names this process, its socket and its log's file;
//! `_ai.localix/daemon/logs` reads that file back; `_ai.localix/daemon/logs/follow` sends a line
//! the daemon writes as it writes it; and `_ai.localix/daemon/restart` is answered, closes the
//! connection, and the same process (the same pid) runs the program again and answers a new
//! `initialize` on the same socket. Unix only: Windows cannot run a program again in place.

#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::path::Path;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_conformance::Home;
use localixd_transport::{CLIENT_MESSAGE_BYTES, LineSink, LineStream, Socket};
use serde_json::{Value, json};
use tokio::process::Command;

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(20);

/// A connection to the daemon: what is sent, what comes, and the next request's id.
struct Client {
    to: LineSink,
    from: LineStream,
    id: u64,
}

impl Client {
    /// Connects to `socket` once it listens, and says `initialize`.
    async fn connect(socket: &Path) -> Self {
        let (to, from) = tokio::time::timeout(WITHIN, async {
            loop {
                if let Ok(pair) = Socket::connect(socket, CLIENT_MESSAGE_BYTES).await {
                    return pair;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        let mut client = Self { to, from, id: 0 };
        let hello = json!({ "protocolVersion": 2,
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
            "info": { "name": "itself-test", "version": "0" } });
        client.call("initialize", hello).await;
        client
    }

    async fn next(&mut self) -> Option<Value> {
        let line = tokio::time::timeout(WITHIN, self.from.next())
            .await
            .unwrap()?;
        Some(serde_json::from_str(&line.ok()?).unwrap())
    }

    /// Calls `method`, giving its answer's result; notifications on the way are skipped.
    async fn call(&mut self, method: &str, params: Value) -> Value {
        self.id += 1;
        let id = self.id;
        let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        self.to.send(request.to_string()).await.unwrap();
        loop {
            let message = self.next().await.expect("the connection closed");
            if message["id"] == id {
                return message
                    .get("result")
                    .cloned()
                    .unwrap_or_else(|| panic!("{message}"));
            }
        }
    }

    /// The next `_ai.localix/daemon/log` whose entries name `event`.
    async fn told(&mut self, event: &str) -> Value {
        loop {
            let message = self.next().await.expect("the connection closed");
            if message["method"] == "_ai.localix/daemon/log"
                && let Some(entry) = message["params"]["entries"]
                    .as_array()
                    .and_then(|entries| entries.iter().find(|entry| entry["event"] == event))
            {
                return entry.clone();
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn serve_says_what_it_is_follows_its_log_and_restarts_in_place() {
    let home = Home::new();
    let log_file = home.path().join("daemon.log");
    let mut serve = Command::new(env!("CARGO_BIN_EXE_localixd"))
        .arg("serve")
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "info")
        .env("LOCALIXD_LOG_FILE", &log_file)
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let socket = home.path().join("daemon.sock");
    let mut client = Client::connect(&socket).await;

    let info = client.call("_ai.localix/daemon/info", json!({})).await;
    assert_eq!(info["pid"], serve.id().unwrap(), "{info}");
    assert_eq!(info["socket"], socket.display().to_string());
    assert_eq!(info["logFile"], log_file.display().to_string());
    assert_eq!(info["restartable"], true);
    assert!(info["store"]["bytes"].as_u64().unwrap() > 0, "{info}");
    assert_eq!(info["link"]["state"], "off", "no link is set: {info}");
    assert!(info["link"].get("url").is_none(), "{info}");

    let logs = client
        .call("_ai.localix/daemon/logs", json!({ "lines": 50 }))
        .await;
    assert_eq!(logs["file"], log_file.display().to_string());
    let entries = logs["entries"].as_array().unwrap();
    assert!(
        entries
            .iter()
            .any(|entry| entry["event"] == "socket.listening"),
        "{logs}"
    );

    let on = json!({ "on": true });
    assert_eq!(
        client.call("_ai.localix/daemon/logs/follow", on).await,
        json!({})
    );
    std::fs::write(
        home.path().join("access.toml"),
        "[devices.local]\nprofile = \"owner\"\n",
    )
    .unwrap();
    let told = client.told("access.grants").await;
    assert_eq!(told["kind"], "line");
    assert_eq!(told["level"], "info");

    let restarted = client.call("_ai.localix/daemon/restart", json!({})).await;
    assert_eq!(restarted, json!({}));
    while client.next().await.is_some() {}

    let mut again = Client::connect(&socket).await;
    let info_again = again.call("_ai.localix/daemon/info", json!({})).await;
    assert_eq!(
        info_again["pid"], info["pid"],
        "the same process runs again"
    );
    let (before, after) = (
        &info["daemon"]["startedAt"],
        &info_again["daemon"]["startedAt"],
    );
    assert!(after.as_str() > before.as_str(), "{before} then {after}");

    localixd_conformance::ending::ask_to_end(serve.id().unwrap()).unwrap();
    let ended = tokio::time::timeout(WITHIN, serve.wait())
        .await
        .unwrap()
        .unwrap();
    assert!(ended.success(), "{ended:?}");
    assert!(!socket.exists(), "the socket is removed when serve ends");
    let text = std::fs::read_to_string(&log_file).unwrap();
    assert!(text.contains("\"daemon.restarting\""), "{text}");
}
