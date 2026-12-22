//! The daemon as a person runs it for the link: `localixd serve` in a [`Home`], asked to end when
//! dropped (`ending.rs`), signed in by `localixd login --code` as a person approves it at the
//! fake issuer ([`sign_in`], [`Login`]), its one-shot commands (`devices add`, `devices revoke
//! <id>`, `identity`, `link --status`, `machines`) run to their end with what they printed, and
//! an ACP client of it held open ([`Acp`]).

mod acp;
mod login;
pub use acp::Acp;
pub use localixd_contracts::relay::Admission;
pub use login::{Ended, Login, sign_in};

use crate::ending::{ended_within, thread};
use crate::{Failure, Home};
use serde_json::{Value, json};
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
        if eventually(WITHIN, || answers(&socket)) {
            Ok(serve)
        } else {
            Err(serve.failed("its socket took no connection"))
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

/// Whether serve takes connections on its socket: the file is there a moment before it does.
#[cfg(unix)]
fn answers(socket: &Path) -> bool {
    std::os::unix::net::UnixStream::connect(socket).is_ok()
}

/// Whether serve's socket is there, as far as it can be told here without its pipe.
#[cfg(not(unix))]
fn answers(socket: &Path) -> bool {
    socket.exists()
}

impl Drop for Serve {
    fn drop(&mut self) {
        let Some(child) = self.child.take() else {
            return;
        };
        let pid = child.id();
        if let Err(error) = crate::ending::ask_to_end(pid) {
            eprintln!("conformance: asking {pid} to end: {error}");
        }
        if ended_within(child, Duration::from_secs(10), |mut child| child.wait()).is_none() {
            eprintln!("conformance: serve {pid} did not end when asked; killed");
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

impl Ran {
    /// As a rig's answer says it: `{"code","stdout","stderr"}`.
    #[must_use]
    pub fn json(&self) -> Value {
        json!({ "code": self.code, "stdout": self.stdout, "stderr": self.stderr })
    }
}

/// The machine's device, as `localixd identity` in `home` says it.
///
/// # Errors
/// A [`Failure`] as for [`run`], or when it says none.
pub fn device(binary: &Path, home: &Home) -> Result<String, Failure> {
    let ran = run(binary, home, &["identity"])?;
    ran.stdout
        .lines()
        .find_map(|line| line.strip_prefix("device: "))
        .map(str::to_owned)
        .ok_or_else(|| Failure(format!("identity: {ran:?}")))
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
    let output = ended_within(child, WITHIN, Child::wait_with_output)
        .ok_or_else(|| Failure(format!("{args:?} did not end in {WITHIN:?}")))?;
    let output = output.map_err(|error| Failure(format!("{args:?}: {error}")))?;
    Ok(Ran {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// How a daemon that links listens and admits.
#[derive(Debug, Clone, Copy)]
pub struct Linked {
    /// How the machine admits its account's devices (`docs/link.md`, "Admission by account or by
    /// the log").
    pub admission: Admission,
    /// The loopback TCP port it listens on too, when one is given: where a page's own stream
    /// comes in ("The same stream on this machine").
    pub tcp: Option<u16>,
    /// The loopback port of its network door, when one is given: devices' own streams alone, as a
    /// phone at home reaches it ("The network door").
    pub door: Option<u16>,
}

impl Linked {
    /// On its socket alone, admitting by `admission`.
    #[must_use]
    pub const fn by(admission: Admission) -> Self {
        Self {
            admission,
            tcp: None,
            door: None,
        }
    }
}

/// Writes `daemon.toml` for a daemon that signs in at `issuer` and links to `relay` while signed
/// in, its socket kept on, as `linked` says; and remote access on (`remote.json`).
///
/// # Errors
/// A [`Failure`] when a file could not be written.
pub fn write_relay(home: &Home, issuer: &str, relay: &str, linked: &Linked) -> Result<(), Failure> {
    let on = |key: &str, port: Option<u16>| {
        port.map_or_else(String::new, |port| {
            format!("{key} = \"127.0.0.1:{port}\"\n")
        })
    };
    let (tcp, door) = (on("tcp", linked.tcp), on("door", linked.door));
    let admission = linked.admission.as_str();
    let toml = format!(
        "[listen]\nsocket = true\n{tcp}{door}\n[account]\nissuer = \"{issuer}\"\n\n[relay]\nurl = \"{relay}\"\nadmission = \"{admission}\"\n"
    );
    home.settings(&toml)
        .map_err(|error| Failure(format!("daemon.toml: {error}")))?;
    std::fs::write(home.path().join("remote.json"), "{\"on\":true}\n")
        .map_err(|error| Failure(format!("remote.json: {error}")))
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
    thread("first-answer", move || {
        let first = stdout.and_then(|out| BufReader::new(out).lines().next()?.ok());
        let _nobody_waits = said.send(first);
    })?;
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
