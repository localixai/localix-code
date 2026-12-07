//! A program in a pseudo-terminal of its own (LXD-032's terminals): it leads a new session whose
//! controlling terminal is the PTY, so Ctrl-C reaches its foreground group as a terminal's would,
//! and it is stopped with its whole group (S3). No `unsafe` (P5): std's `pre_exec` is, so the
//! child is the daemon's own binary re-run as `<helper> __pty-exec -- <argv>` ([`exec`]), which
//! takes the terminal (`setsid`, `TIOCSCTTY`, rustix's safe calls) and then runs the program by
//! its literal argv with the environment it was given and nothing else (S3).
//!
//! The terminal's end is read and written as the runtime says it is ready (tokio's `AsyncFd`):
//! no thread per terminal, no timer but one deadline a stop and one look at the process in front
//! once its output settles (E5, `run.rs`). What a program prints is handed
//! on in chunks of at most [`CHUNK`] bytes, and handing it on is the backpressure: a reader that
//! waits leaves the program blocked on its next write (S6). Nothing here logs what crosses (S7).

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::future::Future;
use std::io;
use std::os::fd::OwnedFd;
use std::os::unix::process::CommandExt as _;
use std::path::PathBuf;
use std::process::Stdio;

use rustix::process::Pid;
use tokio::io::unix::AsyncFd;
use tokio::process::Child;

use crate::error::ProcessError;
use crate::group::Group;
use crate::spawn::{Spawned, spawn};

mod front;
mod master;
mod run;

pub use front::{ARGS, Foreground};
pub use run::{CHUNK, SETTLE};

/// The hidden command of the daemon's binary that becomes the program in a terminal ([`exec`]).
pub const EXEC_COMMAND: &str = "__pty-exec";

/// A terminal's size, in character cells.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    /// Columns.
    pub cols: u16,
    /// Rows.
    pub rows: u16,
}

/// What a terminal starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opening {
    /// The daemon's own binary, re-run as `<helper> __pty-exec -- <argv...>`.
    pub helper: PathBuf,
    /// The program's literal argv, the program first (S3).
    pub argv: Vec<String>,
    /// The folder it starts in.
    pub cwd: PathBuf,
    /// Its whole environment: nothing of the daemon's own is passed beside it.
    pub env: BTreeMap<String, String>,
    /// Its size at the start.
    pub size: Size,
}

/// What the terminal's owner tells a running terminal.
#[derive(Debug)]
pub enum Control {
    /// Bytes typed, written to the program as its terminal takes them.
    Input(Vec<u8>),
    /// A new size; the program is told by the kernel (SIGWINCH).
    Resize(Size),
    /// The program and its group are stopped: SIGHUP, then SIGKILL after the grace.
    Close,
}

/// Where a terminal's output goes.
pub trait Sink {
    /// Hands on one chunk; waiting here holds the program's output back. `false`: nobody takes
    /// output any more, and the terminal is closed.
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send;

    /// Another process came to the terminal's front; a sink that does not care takes it and
    /// drops it. `false`, as for output: nobody takes it any more, and the terminal is closed.
    fn foreground(&mut self, front: Foreground) -> impl Future<Output = bool> + Send {
        drop(front);
        std::future::ready(true)
    }
}

/// A started terminal: its end, its program and the program's group, killed when dropped.
#[derive(Debug)]
pub struct Terminal {
    master: AsyncFd<OwnedFd>,
    child: Child,
    group: Group,
    leader: Option<Pid>,
    program: String,
}

impl Terminal {
    /// The program's process id (its group's once it took the terminal), for the log.
    #[must_use]
    pub fn id(&self) -> Option<u32> {
        self.child.id()
    }
}

/// Opens a terminal of `opening.size` and starts its program in it; a helper the system says is
/// busy, as one just written can be for a moment, is tried again a few times (`spawn.rs`).
///
/// # Errors
/// [`ProcessError::Terminal`] when no terminal could be made, [`ProcessError::Start`] when the
/// helper does not start (an empty argv among it), [`ProcessError::NoId`] when it has no id.
pub async fn open(opening: &Opening) -> Result<Terminal, ProcessError> {
    let program = opening.argv.first().cloned().unwrap_or_default();
    if opening.argv.is_empty() {
        let source = io::Error::new(io::ErrorKind::InvalidInput, "an empty argv");
        return Err(ProcessError::Start { program, source });
    }
    let made = |source: io::Error| ProcessError::Terminal {
        program: program.clone(),
        source,
    };
    let (master, slave) = master::pair(opening.size).map_err(made)?;
    let (input, output) = (
        slave.try_clone().map_err(made)?,
        slave.try_clone().map_err(made)?,
    );
    crate::signals::children_get_default_signals();
    let mut command = tokio::process::Command::new(&opening.helper);
    // Not at the head of a group of its own (`Program::command`'s `process_group(0)`): a group
    // leader may not start a session, and the helper starts one, whose group it then leads.
    command
        .arg(EXEC_COMMAND)
        .arg("--")
        .args(&opening.argv)
        .env_clear()
        .envs(&opening.env)
        .current_dir(&opening.cwd)
        .stdin(Stdio::from(input))
        .stdout(Stdio::from(output))
        .stderr(Stdio::from(slave))
        .kill_on_drop(true);
    let spawned = spawn(&mut command, &program).await;
    // Every copy of the terminal's other end in this process goes now: while one is open here,
    // its end would never read as ended.
    drop(command);
    let Spawned { child, .. } = spawned?;
    let group = Group::of(&child).ok_or_else(|| ProcessError::NoId {
        program: program.clone(),
    })?;
    let leader = child
        .id()
        .and_then(|id| i32::try_from(id).ok())
        .and_then(Pid::from_raw);
    let master = ready_end(master).map_err(made)?;
    Ok(Terminal {
        master,
        child,
        group,
        leader,
        program,
    })
}

/// The master end, read and written as the runtime says it is ready.
///
/// # Errors
/// What the runtime said registering it.
#[expect(
    deprecated,
    reason = "tokio 1.54.1 left `AsyncFd` only the unsafe `register` (P5 forbids it) and this \
              safe constructor, deprecated for owners that may change their descriptor; an \
              `OwnedFd` keeps the one it holds open and the same for the `AsyncFd`'s whole life"
)]
fn ready_end(master: OwnedFd) -> io::Result<AsyncFd<OwnedFd>> {
    AsyncFd::new(master)
}

/// The body of `localixd __pty-exec -- <argv>`, in the child a terminal starts: it leads a new
/// session, takes the terminal on its standard input as its controlling terminal, gives every
/// stop signal its default action again (a daemon started ignoring SIGINT would hand that on), and
/// becomes
/// the program by its literal argv, in the folder and with the environment it was started with.
/// It returns only when one of those fails, with the error to print.
#[must_use]
pub fn exec(args: Vec<OsString>) -> io::Error {
    let mut args = args.into_iter().peekable();
    if args.peek().map(OsString::as_os_str) == Some(OsStr::new("--")) {
        args.next();
    }
    let Some(program) = args.next() else {
        return io::Error::new(io::ErrorKind::InvalidInput, "no program to run");
    };
    if let Err(error) = crate::signals::default_after_exec() {
        return error;
    }
    if let Err(error) = rustix::process::setsid() {
        return error.into();
    }
    if let Err(error) = rustix::process::ioctl_tiocsctty(io::stdin()) {
        return error.into();
    }
    std::process::Command::new(program).args(args).exec()
}
