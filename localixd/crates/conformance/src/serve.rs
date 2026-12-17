//! The daemon as a person runs it for the link: `localixd serve` in a [`Home`], asked to end when
//! dropped (`ending.rs`), signed in by `localixd login --code` as a person approves it at the
//! fake issuer ([`sign_in`], [`Login`]), its one-shot commands (`devices add`, `devices revoke
//! <id>`, `identity`, `link --status`, `machines`) run to their end with what they printed, and
//! an ACP client of it held open ([`Acp`]).

mod acp;
mod login;
pub use acp::Acp;
pub use login::{Ended, Login, sign_in};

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

    /// Every line it logged so far (a test reads what the daemon said of a failure it saw).
    #[must_use]
    pub fn logged(&self) -> String {
        std::fs::read_to_string(&self.log).unwrap_or_default()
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
/// signed in, its socket kept on, admitting by the account's trust log (`[relay] admission =
/// "log"`, what every link case here proves), with remote access on (`remote.json`).
///
/// # Errors
/// A [`Failure`] when the file could not be written.
pub fn write_relay(home: &Home, issuer: &str, relay: &str) -> Result<(), Failure> {
    write_relay_on(home, issuer, relay, None)
}

/// As [`write_relay`], with the daemon listening on the loopback TCP `port` too when one is
/// given: where a page's own stream comes in (`docs/link.md`, "The same stream on this machine")
/// with no daemon taking the shared default port.
///
/// # Errors
/// A [`Failure`] when the file could not be written.
pub fn write_relay_on(
    home: &Home,
    issuer: &str,
    relay: &str,
    port: Option<u16>,
) -> Result<(), Failure> {
    let tcp = port.map_or_else(String::new, |port| format!("tcp = \"127.0.0.1:{port}\"\n"));
    let toml = format!(
        "[listen]\nsocket = true\n{tcp}\n[account]\nissuer = \"{issuer}\"\n\n[relay]\nurl = \"{relay}\"\n{LOG}"
    );
    settled(home, &toml)
}

/// As [`write_relay`], the machine admitting every device of its account (`[relay] admission =
/// "account"`, `docs/link.md`, "Admission by account or by the log"), remote access on.
///
/// # Errors
/// A [`Failure`] when a file could not be written.
pub fn write_relay_by_account(home: &Home, issuer: &str, relay: &str) -> Result<(), Failure> {
    let toml = format!(
        "[listen]\nsocket = true\n\n[account]\nissuer = \"{issuer}\"\n\n[relay]\nurl = \"{relay}\"\nadmission = \"account\"\n"
    );
    settled(home, &toml)
}

/// How the link cases' machines admit: by the account's trust log.
const LOG: &str = "admission = \"log\"\n";

/// `daemon.toml` as `toml`, and remote access on, so a signed-in daemon links.
fn settled(home: &Home, toml: &str) -> Result<(), Failure> {
    home.settings(toml)
        .map_err(|error| Failure(format!("daemon.toml: {error}")))?;
    std::fs::write(home.path().join("remote.json"), "{\"on\":true}\n")
        .map_err(|error| Failure(format!("remote.json: {error}")))
}

/// As [`write_relay`], with the network door (`[listen] door`) on the loopback `port`: devices'
/// own streams alone, as a phone at home reaches it (`docs/link.md`, "The network door").
///
/// # Errors
/// A [`Failure`] when the file could not be written.
pub fn write_relay_door(home: &Home, issuer: &str, relay: &str, port: u16) -> Result<(), Failure> {
    let toml = format!(
        "[listen]\nsocket = true\ndoor = \"127.0.0.1:{port}\"\n\n[account]\nissuer = \"{issuer}\"\n\n[relay]\nurl = \"{relay}\"\n{LOG}"
    );
    settled(home, &toml)
}

/// A loopback TCP port free a moment ago, for a daemon to listen on.
///
/// # Errors
/// A [`Failure`] when the system gives none.
pub fn free_port() -> Result<u16, Failure> {
    std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|listener| listener.local_addr())
        .map(|address| address.port())
        .map_err(|error| Failure(format!("no free port: {error}")))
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
pub(crate) fn line<T>(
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
pub(crate) fn command(binary: &Path, home: &Home) -> Command {
    let mut command = Command::new(binary);
    let path = crate::daemon::path_with(home.bin());
    command
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .env("PATH", path);
    command
}
