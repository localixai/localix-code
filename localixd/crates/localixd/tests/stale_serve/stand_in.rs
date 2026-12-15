//! A `serve` of an older release, as a machine that updated its daemon may still run: this test
//! program run again as a child ([`OldServe::start`]), it claims the folder's socket as every
//! `serve` does (`daemon.pid` written, or left empty as a release that wrote none) and answers
//! `initialize` with what it is told to say, `session/list` and `_ai.localix/terminals/list`
//! with what it is told it holds (a turn running, a terminal open, nothing) or, as a release
//! before them, `-32601`, as it answers every other request. It ends only when signalled, so a
//! case sees whether the bridge ended it.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use futures::{SinkExt as _, StreamExt as _};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Socket};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, BufReader};
use tokio::process::{Child, Command};

use crate::fixture::WITHIN;

/// The folder the child serves; set only in the child.
const HOME: &str = "STALE_SERVE_STAND_IN_HOME";
/// The version its `initialize` answer says under `ai.localix/daemon`; absent, it says nothing.
const VERSION: &str = "STALE_SERVE_STAND_IN_VERSION";
/// Set when it leaves `daemon.pid` empty.
const NO_PID: &str = "STALE_SERVE_STAND_IN_NO_PID";
/// What it holds ([`Holds`]); absent, it answers neither list.
const HOLDS: &str = "STALE_SERVE_STAND_IN_HOLDS";
/// What it says once it listens.
const LISTENING: &str = "stand-in: listening";

/// What the old `serve` says of itself.
pub(crate) enum Says {
    /// No `ai.localix/daemon` and no protocol: the oldest releases, and the bug's shape.
    Nothing,
    /// This version under `ai.localix/daemon`, with this build's protocol.
    Version(&'static str),
}

/// What the old `serve` says it holds when asked.
#[derive(Clone, Copy)]
pub(crate) enum Holds {
    /// One session whose turn is idle, and no terminal.
    Nothing,
    /// One session whose turn runs.
    Turn,
    /// One terminal whose program runs.
    Terminal,
    /// It answers neither list (`-32601`), as a release before them.
    Unsaid,
}

impl Holds {
    fn name(self) -> Option<&'static str> {
        match self {
            Self::Nothing => Some("nothing"),
            Self::Turn => Some("turn"),
            Self::Terminal => Some("terminal"),
            Self::Unsaid => None,
        }
    }
}

/// The old `serve` running as a child, killed when dropped.
pub(crate) struct OldServe(pub(crate) Child);

impl OldServe {
    /// Starts it on `home`'s socket and waits until it listens.
    pub(crate) async fn start(home: &Path, says: &Says, holds: Holds, writes_pid: bool) -> Self {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "stand_in_old_serve",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(HOME, home)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        if let Says::Version(version) = says {
            command.env(VERSION, version);
        }
        if !writes_pid {
            command.env(NO_PID, "1");
        }
        if let Some(holds) = holds.name() {
            command.env(HOLDS, holds);
        }
        let mut child = command.spawn().unwrap();
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let listening = tokio::time::timeout(WITHIN, async {
            while let Some(line) = lines.next_line().await.unwrap() {
                // libtest says the case's name on the same line first.
                if line.ends_with(LISTENING) {
                    return true;
                }
            }
            false
        });
        assert!(listening.await.unwrap(), "the stand-in did not listen");
        // Its output is read no more; what it says after is not waited on.
        tokio::spawn(async move { while let Ok(Some(_line)) = lines.next_line().await {} });
        Self(child)
    }

    /// Its pid.
    pub(crate) fn pid(&self) -> u32 {
        self.0.id().unwrap()
    }

    /// Whether it still runs.
    pub(crate) fn runs(&mut self) -> bool {
        self.0.try_wait().unwrap().is_none()
    }

    /// Waits for it to end; whether it did within the bound.
    pub(crate) async fn ended(&mut self) -> bool {
        tokio::time::timeout(WITHIN, self.0.wait()).await.is_ok()
    }
}

/// The child's side: serves until signalled when this program was run as the stand-in.
pub(crate) async fn serve_when_asked() {
    let Some(home) = std::env::var_os(HOME).map(PathBuf::from) else {
        return;
    };
    let socket = Socket::claim(&home.join("daemon.sock")).await.unwrap();
    if std::env::var_os(NO_PID).is_some() {
        std::fs::write(home.join("daemon.pid"), "").unwrap();
    }
    let answer = initialized(std::env::var(VERSION).ok());
    let holds = std::env::var(HOLDS).ok();
    // Said on its own output, which the case reads (a test's print is captured).
    let mut out = std::io::stdout();
    std::io::Write::write_all(&mut out, format!("{LISTENING}\n").as_bytes()).unwrap();
    std::io::Write::flush(&mut out).unwrap();
    while let Ok(stream) = socket.accept().await {
        let (answer, holds) = (answer.clone(), holds.clone());
        tokio::spawn(async move {
            let Ok(request) = localixd_transport::read_request(stream).await else {
                return;
            };
            let Ok((mut to, mut from)) = request.upgrade(CLIENT_MESSAGE_BYTES, &[], None).await
            else {
                return;
            };
            while let Some(Ok(line)) = from.next().await {
                let message: Value = serde_json::from_str(&line).unwrap_or_default();
                let (Some(id), Some(method)) = (message.get("id"), message.get("method")) else {
                    continue;
                };
                let result = match method.as_str() {
                    Some("initialize") => Some(answer.clone()),
                    Some(method) => listed(method, holds.as_deref()),
                    None => None,
                };
                let reply = match result {
                    Some(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
                    None => json!({ "jsonrpc": "2.0", "id": id,
                        "error": { "code": -32601, "message": "Method not found" } }),
                };
                if to.send(reply.to_string()).await.is_err() {
                    return;
                }
            }
        });
    }
}

/// The `initialize` result it gives, with `ai.localix/daemon` when it says a version.
fn initialized(version: Option<String>) -> Value {
    let mut result = json!({
        "protocolVersion": 2,
        "capabilities": {},
        "authMethods": [],
        "info": { "name": "localixd", "version": version.clone().unwrap_or_else(|| "0.1.0".into()) },
    });
    if let Some(version) = version {
        let protocol = localixd_contracts::meta::LOCALIX_PROTOCOL;
        result["_meta"] = json!({ "ai.localix/daemon": {
            "version": version, "protocol": protocol, "harnesses": [] } });
        result["capabilities"]["_meta"] = json!({ "ai.localix/protocol": protocol });
    }
    result
}

/// Its answer to a list it is asked, by what it `holds`; none when it says neither.
fn listed(method: &str, holds: Option<&str>) -> Option<Value> {
    let holds = holds?;
    let turn = if holds == "turn" { "running" } else { "idle" };
    match method {
        "session/list" => Some(json!({ "sessions": [{
            "sessionId": "s-1", "cwd": "/",
            "_meta": { "ai.localix/turn": { "state": turn } } }] })),
        "_ai.localix/terminals/list" if holds == "terminal" => Some(json!({ "terminals": [{
            "terminalId": "t-1", "source": { "kind": "shell" }, "cwd": "/",
            "cols": 80, "rows": 24 }] })),
        "_ai.localix/terminals/list" => Some(json!({ "terminals": [] })),
        _ => None,
    }
}
