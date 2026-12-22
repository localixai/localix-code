//! [`Pty`] on Unix: the program leads a new session whose controlling terminal is the PTY, so
//! Ctrl-C reaches its foreground group as a terminal's would, and it is stopped with its whole
//! group (S3). No `unsafe` (P5): std's `pre_exec` is, so the child is the daemon's own binary
//! re-run as `<helper> __pty-exec -- <argv>` ([`Pty::exec`]), which takes the terminal
//! (`setsid`, `TIOCSCTTY`, rustix's safe calls) and then runs the program by its literal argv
//! with the environment it was given and nothing else (S3). The terminal's end is read and
//! written as the runtime says it is ready (tokio's `AsyncFd`), no thread of its own.

use std::ffi::{OsStr, OsString};
use std::io;
use std::os::fd::{AsFd, OwnedFd};
use std::os::unix::process::CommandExt as _;
use std::process::Stdio;

use rustix::process::Pid;
use tokio::io::unix::AsyncFd;
use tokio::process::Child;
use tokio::sync::mpsc;

use crate::error::ProcessError;
use crate::group::Group;
use crate::os::{ProcessTree as _, Pty, Tree};
use crate::program::Exit;
use crate::pty::{Control, EXEC_COMMAND, Opening, Sink};
use crate::spawn::{Spawned, spawn};

mod master;
mod run;

/// A started terminal: its end, its program and the program's group, killed when dropped.
#[derive(Debug)]
pub(crate) struct Terminal {
    master: AsyncFd<OwnedFd>,
    child: Child,
    group: Group,
    leader: Pid,
    program: String,
}

impl Pty for Terminal {
    fn open(opening: &Opening) -> impl Future<Output = Result<Self, ProcessError>> + Send {
        open(opening)
    }

    /// The program's process id (its group's once it took the terminal).
    fn id(&self) -> Option<u32> {
        self.child.id()
    }

    fn run<S: Sink + Send>(
        self,
        control: mpsc::Receiver<Control>,
        sink: S,
    ) -> impl Future<Output = Result<Exit, ProcessError>> + Send {
        self.run_until_gone(control, sink)
    }

    fn exec(args: Vec<OsString>) -> io::Error {
        exec(args)
    }
}

/// The group in front of the terminal whose end is `end`, by its id; none when the system does
/// not say (its program has not taken it yet, or its other end is gone). `tcgetpgrp`, a safe
/// call (P5).
fn front_group(end: impl AsFd) -> Option<u32> {
    let group = rustix::termios::tcgetpgrp(end).ok()?;
    Some(group.as_raw_nonzero().get().unsigned_abs())
}

/// Opens a terminal of `opening.size` and starts its program in it; a helper the system says is
/// busy, as one just written can be for a moment, is tried again a few times (`spawn.rs`).
async fn open(opening: &Opening) -> Result<Terminal, ProcessError> {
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
    Tree::prepare();
    let mut command = tokio::process::Command::new(&opening.helper);
    // Not at the head of a group of its own (`Program::command`'s `ProcessTree::lead`): a group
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
    let no_id = || ProcessError::NoId {
        program: program.clone(),
    };
    let leader = child
        .id()
        .and_then(|id| i32::try_from(id).ok())
        .and_then(Pid::from_raw)
        .ok_or_else(no_id)?;
    let group = Group::of(&child).ok_or_else(no_id)?;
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
fn exec(args: Vec<OsString>) -> io::Error {
    let mut args = args.into_iter().peekable();
    if args.peek().map(OsString::as_os_str) == Some(OsStr::new("--")) {
        args.next();
    }
    let Some(program) = args.next() else {
        return io::Error::new(io::ErrorKind::InvalidInput, "no program to run");
    };
    if let Err(error) = super::signals::default_after_exec() {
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
