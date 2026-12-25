//! `localixd acp` reaching the one shared `serve` of its folder: the one that answers on the
//! socket, else one it starts. The start is detached (`localixd_process::detach`: its own process
//! group, no input, its log in `daemon.log`, 0600 and bounded, S4, S6), so closing the editor that
//! started it ends neither the daemon nor a turn running in it (D6). The new `serve` says one
//! line on its output once it holds the socket and listens ([`SERVING`]), or, when another one
//! won the claim, that one is running ([`RUNNING`]) and it exits 0; `acp` waits for that line
//! with one deadline (E5) and bridges either way. When the folder cannot hold a socket, the start
//! fails, the line is late or another, `acp` serves in its own process as `--embedded` does, and
//! says why in its log. `serve --detach` ([`detach`]) starts one the same way for a person or an
//! install script, and says the line it waited for, or why none came with the log's last lines.

use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::time::Duration;

use localixd_core::{Level, Log};
use localixd_os::{Native, Places as _, PrivateFiles as _};
use localixd_process::{FirstLine, Program};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Holder, Lines, Pid, Socket};

use crate::log::Logger;

/// The start of the line a `serve` says once it listens: `<this><socket> (pid <n>)`.
pub const SERVING: &str = "localixd: serving on ";

/// The start of the line a `serve` says when another one holds its folder.
pub const RUNNING: &str = "localixd: already running on ";

/// Set in the environment of a `serve` started here: it widens its `PATH` from the login shell
/// (`crate::login_path`) and takes the variable out of what it passes on. Its value is who asked:
/// [`FOR_A_CLIENT`] or [`TO_STAY`].
pub const DETACHED: &str = "LOCALIXD_DETACHED";

/// An `acp` started it for its client.
const FOR_A_CLIENT: &str = "1";

/// `serve --detach` started it, for a daemon that stays (`crate::restart`); in Termux the command
/// `install.sh` writes there, which says this same word.
const TO_STAY: &str = "stay";

/// The log a detached `serve` writes when `LOCALIXD_LOG_FILE` names none, in its folder.
pub const DAEMON_LOG: &str = "daemon.log";

/// How long a started `serve` may take to say it listens: the login shell's deadline and the
/// harnesses' version probes (each with its own deadline, all at once), with room to spare.
const READY_WITHIN: Duration = Duration::from_secs(20);

/// How many of the log's last lines a failed `serve --detach` says.
const TAIL_LINES: usize = 12;

/// The most of the log's end read for them.
const TAIL_BYTES: u64 = 16 * 1024;

/// Why no `serve` was started.
#[derive(Debug, thiserror::Error)]
pub enum NotStarted {
    /// The folder's socket path is longer than a socket's may be.
    #[error("{} is too long for a socket", .0.display())]
    SocketPath(PathBuf),
    /// This program's file is not known.
    #[error("this program's file is unknown: {0}")]
    Program(#[source] std::io::Error),
    /// The log could not be opened.
    #[error("{}: {source}", path.display())]
    Log {
        /// The log.
        path: PathBuf,
        /// What the system said.
        #[source]
        source: std::io::Error,
    },
    /// It could not be started, or its output not read.
    #[error(transparent)]
    Process(#[from] localixd_process::ProcessError),
    /// It ended, or closed its output, without saying it listens.
    #[error("serve ended before it said it listens (its log: {})", .0.display())]
    Ended(PathBuf),
    /// It said nothing within [`READY_WITHIN`].
    #[error("serve did not say it listens within {READY_WITHIN:?}")]
    Late,
    /// It said something else.
    #[error("serve said {0:?}")]
    Said(String),
}

/// Whether `serve --detach` started this `serve`.
pub(crate) fn kept() -> bool {
    std::env::var_os(DETACHED).is_some_and(|who| who == TO_STAY)
}

/// The socket the `serve` of `home` holds.
pub(crate) fn socket(home: &Path) -> PathBuf {
    home.join("daemon.sock")
}

/// Where a client of this machine reaches `serve` on its socket, as the device `local`.
pub const LOCAL_URL: &str = "ws://localhost/acp";

/// The `serve` reached on `socket` at `url`: the one that answers, else one started; none when
/// neither, said in the log, and `acp` serves on its own.
pub async fn reach(
    home: &Path,
    socket: &Path,
    url: &str,
    env: &BTreeMap<String, String>,
    log: Logger,
) -> Option<Lines> {
    if let Ok(daemon) = Socket::connect_to(socket, url, CLIENT_MESSAGE_BYTES).await {
        return Some(daemon);
    }
    let said = match start(home, socket, env, (&["serve".to_owned()], FOR_A_CLIENT)).await {
        Ok(said) => said,
        Err(why) => {
            log.write(&Log::new(Level::Warn, "serve.not_started").with("reason", why));
            return None;
        }
    };
    let event = if said.starts_with(RUNNING) {
        "serve.joined"
    } else {
        "serve.started"
    };
    log.write(&Log::new(Level::Info, event).with("said", &said));
    match Socket::connect_to(socket, url, CLIENT_MESSAGE_BYTES).await {
        Ok(daemon) => Some(daemon),
        Err(error) => {
            log.write(&Log::new(Level::Warn, "serve.unreachable").with("error", error));
            None
        }
    }
}

/// `localixd serve --detach`: a `serve` of `args` started in the background as `acp` starts one,
/// its line said on stdout once it answers (or that one runs already), exit 0; else why not and
/// the log's last lines on stderr, exit 1.
pub fn detach(args: &[String]) -> std::process::ExitCode {
    let env = Native::environment();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build();
    let said = match runtime {
        Ok(runtime) => runtime.block_on(detached(&env, args)),
        Err(error) => Err(format!(
            "localixd: serve did not start: the runtime: {error}"
        )),
    };
    let (failed, text) = match &said {
        Ok(line) => (false, line),
        Err(words) => (true, words),
    };
    crate::cli::write(failed, &format!("{}\n", text.trim_end()));
    std::process::ExitCode::from(u8::from(failed))
}

/// The line of the `serve` that answers now: the one running, else one started detached.
async fn detached(env: &BTreeMap<String, String>, args: &[String]) -> Result<String, String> {
    let failed = |why: &dyn std::fmt::Display| format!("localixd: serve did not start: {why}");
    let home = crate::boot::home(env).map_err(|error| failed(&error))?;
    let socket = socket(&home);
    if let Ok(Some(Holder { pid })) = Socket::holder(&socket).await {
        return Ok(format!("{RUNNING}{} ({})", socket.display(), Pid(pid)));
    }
    let started = start(&home, &socket, env, (args, TO_STAY)).await;
    started.map_err(|why| {
        let tail = last_lines(&log_file(&home, env));
        if tail.is_empty() {
            failed(&why)
        } else {
            format!("{}\nThe log's last lines:\n{tail}", failed(&why))
        }
    })
}

/// The log a detached `serve` of `home` writes.
fn log_file(home: &Path, env: &BTreeMap<String, String>) -> PathBuf {
    env.get("LOCALIXD_LOG_FILE")
        .map_or_else(|| home.join(DAEMON_LOG), PathBuf::from)
}

/// The last [`TAIL_LINES`] lines of `path`, read from at most its last [`TAIL_BYTES`]; nothing
/// when it cannot be read.
fn last_lines(path: &Path) -> String {
    use std::io::{Read as _, Seek as _, SeekFrom};
    let Ok(mut file) = std::fs::File::open(path) else {
        return String::new();
    };
    let size = file.metadata().map_or(0, |found| found.len());
    let mut bytes = Vec::new();
    let read = file
        .seek(SeekFrom::Start(size.saturating_sub(TAIL_BYTES)))
        .and_then(|_| file.take(TAIL_BYTES).read_to_end(&mut bytes));
    if read.is_err() {
        return String::new();
    }
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<&str> = text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    let from = lines.len().saturating_sub(TAIL_LINES);
    lines.get(from..).unwrap_or_default().join("\n")
}

/// Starts `serve` (`args`, its name first) detached for `whom` ([`DETACHED`]) and waits for its
/// line.
async fn start(
    home: &Path,
    socket: &Path,
    env: &BTreeMap<String, String>,
    (args, whom): (&[String], &str),
) -> Result<String, NotStarted> {
    if !Socket::fits(socket) {
        return Err(NotStarted::SocketPath(socket.to_owned()));
    }
    let file = crate::watch::program_file(env).map_err(NotStarted::Program)?;
    let mut passed = env.clone();
    passed.insert(DETACHED.to_owned(), whom.to_owned());
    let log = log_file(home, env);
    passed.insert(
        "LOCALIXD_LOG_FILE".to_owned(),
        log.to_string_lossy().into_owned(),
    );
    // What is not a log line (a panic's message) goes to the same file.
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    let errors = Native::open_private(&mut options, &log).map_err(|source| NotStarted::Log {
        path: log.clone(),
        source,
    })?;
    let program = Program::new(file).args(args).env(passed.iter()).cwd(home);
    let started = localixd_process::detach(&program, errors).await?;
    match started.first_line(READY_WITHIN).await? {
        FirstLine::Said(line) if line.starts_with(SERVING) || line.starts_with(RUNNING) => Ok(line),
        FirstLine::Said(line) => Err(NotStarted::Said(line)),
        FirstLine::Closed => Err(NotStarted::Ended(log)),
        FirstLine::Late => Err(NotStarted::Late),
    }
}

/// Says on stdout that this `serve` listens on `socket`, for the `acp` that started it.
pub fn say_serving(socket: &Path) {
    say(SERVING, socket, Some(std::process::id()));
}

/// Says on stdout that the `serve` with `pid` holds `socket`.
pub fn say_running(socket: &Path, pid: Option<u32>) {
    say(RUNNING, socket, pid);
}

fn say(what: &str, socket: &Path, pid: Option<u32>) {
    let line = format!("{what}{} ({})\n", socket.display(), Pid(pid));
    let mut stdout = std::io::stdout();
    // Whoever started it may be gone: nothing more can be said then.
    let said = std::io::Write::write_all(&mut stdout, line.as_bytes())
        .and_then(|()| std::io::Write::flush(&mut stdout));
    drop(said);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_in_termux_starts_a_serve_that_stays() {
        let script = include_str!("../../../install.sh");
        assert!(script.contains(&format!("inside {DETACHED}={TO_STAY} ")));
    }

    #[test]
    fn a_failed_start_says_the_logs_last_lines_only() {
        let folder = std::env::temp_dir().join(format!("localixd-tail-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let log = folder.join(DAEMON_LOG);
        let lines: Vec<String> = (0..40).map(|at| format!("line {at}")).collect();
        std::fs::write(&log, format!("{}\n\n", lines.join("\n"))).unwrap();
        let tail = last_lines(&log);
        assert_eq!(tail.lines().count(), TAIL_LINES);
        assert!(
            tail.starts_with("line 28\n") && tail.ends_with("line 39"),
            "{tail}"
        );
        assert_eq!(last_lines(&folder.join("none.log")), "");
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
