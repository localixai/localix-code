//! The daemon as a person runs it for the link: `localixd serve` in a [`Home`], asked to end when
//! dropped (`ending.rs`), signed in by `localixd login --code` as a person approves it at the
//! fake issuer ([`sign_in`]), and its one-shot commands (`devices add`, `devices revoke <id>`,
//! `identity`, `link --status`, `machines`) run to their end with what they printed.

use crate::issuer::Served;
use crate::{Failure, Home};
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

/// How long `serve` may take to answer on its socket, and a one-shot command to end.
const WITHIN: Duration = Duration::from_secs(30);

/// A running `localixd serve`.
#[derive(Debug)]
pub struct Serve {
    child: Option<Child>,
    log: PathBuf,
}

impl Serve {
    /// Starts `serve` of the daemon at `binary` in `home` and waits until it answers on its Unix socket.
    ///
    /// # Errors
    /// A [`Failure`] when it does not start, or its socket does not appear in time.
    pub fn start(binary: &Path, home: &Home) -> Result<Self, Failure> {
        let log = home.path().join("serve.log");
        let stderr =
            std::fs::File::create(&log).map_err(|error| Failure(format!("serve log: {error}")))?;
        let child = command(binary, home)
            .arg("serve")
            .env("LOCALIXD_LOG", "info")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(stderr)
            .spawn()
            .map_err(|error| Failure(format!("serve did not start: {error}")))?;
        let serve = Self {
            child: Some(child),
            log,
        };
        let socket = home.path().join("daemon.sock");
        if eventually(WITHIN, || socket.exists()) {
            Ok(serve)
        } else {
            Err(serve.failed("its socket did not appear"))
        }
    }

    /// A failure that quotes the end of what `serve` logged.
    #[must_use]
    pub fn failed(&self, why: &str) -> Failure {
        let log = std::fs::read_to_string(&self.log).unwrap_or_default();
        let tail: Vec<&str> = log.lines().rev().take(6).collect();
        Failure(format!("serve: {why}; log: {tail:?}"))
    }
}

impl Drop for Serve {
    fn drop(&mut self) {
        let Some(mut child) = self.child.take() else {
            return;
        };
        let pid = child.id();
        if let Err(error) = crate::ending::ask_to_end(pid) {
            eprintln!("conformance: asking {pid} to end: {error}");
        }
        let (done, exited) = sync_channel(1);
        let spawned = std::thread::Builder::new()
            .name("serve-wait".into())
            .spawn(move || {
                let _nobody_waits = done.send(child.wait().is_ok());
            });
        if spawned.is_ok() && exited.recv_timeout(Duration::from_secs(10)).is_ok() {
            return;
        }
        eprintln!("conformance: serve {pid} did not end when asked; killed");
        if let Err(error) = crate::ending::kill_now(pid) {
            eprintln!("conformance: killing {pid}: {error}");
        }
    }
}

/// What a one-shot command printed and how it ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ran {
    /// Its exit code; `None` when a signal ended it.
    pub code: Option<i32>,
    /// What it wrote to stdout.
    pub stdout: String,
    /// What it wrote to stderr.
    pub stderr: String,
}

/// Runs `localixd <args>` (the daemon at `binary`) in `home` to its end.
///
/// # Errors
/// A [`Failure`] when it does not start or has not ended within 30 s (it is then killed).
pub fn run(binary: &Path, home: &Home, args: &[&str]) -> Result<Ran, Failure> {
    let child = command(binary, home)
        .args(args)
        .env("LOCALIXD_LOG", "warn")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| Failure(format!("{args:?} did not start: {error}")))?;
    let pid = child.id();
    let (done, ended) = sync_channel(1);
    std::thread::Builder::new()
        .name("command-wait".into())
        .spawn(move || {
            let _nobody_waits = done.send(child.wait_with_output());
        })
        .map_err(|error| Failure(format!("waiter: {error}")))?;
    let Ok(output) = ended.recv_timeout(WITHIN) else {
        let _gone = crate::ending::kill_now(pid);
        return Err(Failure(format!("{args:?} did not end in {WITHIN:?}")));
    };
    let output = output.map_err(|error| Failure(format!("{args:?}: {error}")))?;
    Ok(Ran {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Writes `daemon.toml` for a daemon that signs in at `issuer` and links to `relay` while
/// signed in, its socket kept on.
///
/// # Errors
/// A [`Failure`] when the file could not be written.
pub fn write_relay(home: &Home, issuer: &str, relay: &str) -> Result<(), Failure> {
    let toml = format!(
        "[listen]\nsocket = true\n\n[account]\nissuer = \"{issuer}\"\n\n[relay]\nurl = \"{relay}\"\n"
    );
    home.settings(&toml)
        .map_err(|error| Failure(format!("daemon.toml: {error}")))
}

/// `localixd login --code` in `home`, whose `serve` runs, approved at `issuer` as the person
/// approves it on another device: done once it says it signed in.
///
/// # Errors
/// A [`Failure`] quoting what it printed when it did not sign in within 30 s.
pub fn sign_in(binary: &Path, home: &Home, issuer: &Served) -> Result<(), Failure> {
    let mut child = command(binary, home)
        .args(["login", "--code"])
        .env("LOCALIXD_LOG", "warn")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| Failure(format!("login did not start: {error}")))?;
    let stdout = child.stdout.take();
    let (said, lines) = sync_channel(64);
    std::thread::Builder::new()
        .name("login-lines".into())
        .spawn(move || {
            for line in stdout
                .map(BufReader::new)
                .into_iter()
                .flat_map(BufRead::lines)
            {
                let Ok(line) = line else { break };
                if said.send(line).is_err() {
                    break;
                }
            }
        })
        .map_err(|error| Failure(format!("login: {error}")))?;
    let mut heard = Vec::new();
    let code = line(&lines, &mut heard, |line| {
        line.strip_prefix("and enter the code ").map(str::to_owned)
    });
    if let Some(code) = &code {
        issuer.approve(code);
    }
    let signed = code.and_then(|_| {
        line(&lines, &mut heard, |line| {
            line.starts_with("Signed in as ").then_some(())
        })
    });
    let ended = child
        .wait()
        .map_err(|error| Failure(format!("login: {error}")))?;
    if signed.is_some() && ended.success() {
        Ok(())
    } else {
        Err(Failure(format!("login --code ended {ended}: {heard:?}")))
    }
}

/// `localixd <args>` in `home` given `line` on its stdin: the first line it answers, within 30
/// s; it is ended then (for `acp`, which serves until its stdin ends).
///
/// # Errors
/// A [`Failure`] when it does not start or answers nothing in time.
pub fn first_answer(
    binary: &Path,
    home: &Home,
    args: &[&str],
    line: &str,
) -> Result<String, Failure> {
    let mut child = command(binary, home)
        .args(args)
        .env("LOCALIXD_LOG", "warn")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| Failure(format!("{args:?} did not start: {error}")))?;
    let mut stdin = child.stdin.take();
    let written = stdin.as_mut().map(|stdin| {
        use std::io::Write as _;
        stdin
            .write_all(format!("{line}\n").as_bytes())
            .and_then(|()| stdin.flush())
    });
    let stdout = child.stdout.take();
    let (said, answered) = sync_channel(1);
    std::thread::Builder::new()
        .name("first-answer".into())
        .spawn(move || {
            let first = stdout.and_then(|out| BufReader::new(out).lines().next()?.ok());
            let _nobody_waits = said.send(first);
        })
        .map_err(|error| Failure(format!("{args:?}: {error}")))?;
    let first = answered.recv_timeout(WITHIN).ok().flatten();
    drop(stdin);
    if let Err(error) = crate::ending::kill_now(child.id()) {
        eprintln!("conformance: ending {args:?}: {error}");
    }
    let _ended = child.wait();
    match (written, first) {
        (Some(Ok(())), Some(first)) => Ok(first),
        (written, first) => Err(Failure(format!(
            "{args:?}: written {written:?}, answered {first:?}"
        ))),
    }
}

/// The first line `pick` takes something from, within [`WITHIN`]; each line kept in `heard`.
fn line<T>(
    lines: &Receiver<String>,
    heard: &mut Vec<String>,
    pick: impl Fn(&str) -> Option<T>,
) -> Option<T> {
    let until = Instant::now() + WITHIN;
    loop {
        let left = until.checked_duration_since(Instant::now())?;
        let line = lines.recv_timeout(left).ok()?;
        let picked = pick(&line);
        heard.push(line);
        if picked.is_some() {
            return picked;
        }
    }
}

/// `link.status.json` as `serve` last wrote it, if it reads as JSON.
#[must_use]
pub fn link_status(home: &Home) -> Option<Value> {
    let text = std::fs::read_to_string(home.path().join("link.status.json")).ok()?;
    serde_json::from_str(&text).ok()
}

/// Whether `holds` came true within `within`, asked every 50 ms: for a file another process
/// writes, of which this process hears no event.
#[must_use]
pub fn eventually(within: Duration, mut holds: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + within;
    loop {
        if holds() {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::park_timeout(Duration::from_millis(50));
    }
}

/// The daemon at `binary`, in `home`, with the conformance suite's environment.
fn command(binary: &Path, home: &Home) -> Command {
    let mut command = Command::new(binary);
    let path = crate::daemon::path_with(home.bin());
    command
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .env("PATH", path);
    command
}
