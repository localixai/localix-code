//! The process adapter's system (AGENTS.md R6): what starting, stopping and watching processes is
//! on one operating system, as three ports, each with one implementation per system, composed
//! here once. Everything else in the crate (a run, a launch, a stop's grace, a terminal's
//! contract) names these ports alone.
//!
//! - [`ProcessTree`]: a child and everything it starts, stopped as one, and how a child ended;
//! - [`Processes`]: the machine's other processes: one asked to end, this one asked to end or
//!   replaced by another program, the table of what runs;
//! - [`Pty`]: a program in a terminal of its own.

use std::ffi::{OsStr, OsString};
use std::fmt::Debug;
use std::future::Future;
use std::io;
use std::process::ExitStatus;

use tokio::process::Child;
use tokio::sync::mpsc;

use crate::error::ProcessError;
use crate::program::Exit;
use crate::pty::{Control, Opening, Sink};
use crate::table::Row;

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

/// This system's process tree.
#[cfg(unix)]
pub(crate) type Tree = unix::Group;
/// This system's machine of processes.
#[cfg(unix)]
pub(crate) type Native = unix::Unix;
/// This system's terminal.
#[cfg(unix)]
pub(crate) type Terminal = unix::Terminal;

/// This system's process tree.
#[cfg(windows)]
pub(crate) type Tree = windows::Job;
/// This system's machine of processes.
#[cfg(windows)]
pub(crate) type Native = windows::Windows;
/// This system's terminal.
#[cfg(windows)]
pub(crate) type Terminal = windows::Terminal;

/// A child and everything it started, however deep: what a stop reaches (S3).
pub(crate) trait ProcessTree: Sized + Debug + Send + Sync {
    /// Readies this process before it starts a child, so a stop reaches the child however the
    /// daemon itself was started. Only the first call does anything.
    fn prepare();

    /// The command that starts `file` with `args`, given its environment `env`: as it is on
    /// Unix; on Windows the program found by `PATHEXT` on that environment's `PATH`, npm's batch
    /// shim as the program it names, any other batch file through the command interpreter with
    /// its line escaped for it (`localixd_os::windows::command::resolve`).
    fn command(
        file: &OsStr,
        args: &[OsString],
        env: &[(OsString, OsString)],
    ) -> tokio::process::Command;

    /// `command` starts its program at the root of a tree of its own.
    fn lead(command: &mut tokio::process::Command);

    /// `command`, made by [`Self::lead`], starts the one program meant to outlive this process
    /// instead: in no tree this process stops, untouched by what stops its starter's.
    fn detach(command: &mut tokio::process::Command);

    /// The tree `child` roots; none once it was reaped.
    fn of(child: &Child) -> Option<Self>;

    /// The tree whose id is `id`, which this process did not start (one an earlier run left).
    fn left(id: u32) -> Option<Self>;

    /// Asks every member to end, as a stop from outside does; whether any was there.
    fn terminate(&self) -> bool;

    /// Ends every member now; whether any was there.
    fn kill(&self) -> bool;

    /// Whether any member is still there.
    fn alive(&self) -> bool;

    /// Releases automatic termination on drop once the tree is intentionally disarmed.
    fn disarm(&self);

    /// How a child ended, as the system's status says it.
    fn exit(status: ExitStatus) -> Exit;

    /// How a child this adapter killed ended, when its status could not be read.
    fn killed() -> Exit;
}

/// The machine's processes, this one among them.
pub(crate) trait Processes {
    /// Asks the process `pid`, not a child of this one, to end as a stop from outside does.
    ///
    /// # Errors
    /// What the system said (gone, not this user's).
    fn ask_to_end(pid: u32) -> io::Result<()>;

    /// Waits until the system asks this process to end (a stop, an interrupt); false at once
    /// when that cannot be listened for.
    fn asked_to_end() -> impl Future<Output = bool> + Send;

    /// Every process of the machine; none when the table cannot be read.
    fn everything() -> impl Future<Output = Option<Vec<Row>>> + Send;

    /// The processes `pids` name, those still there; none when the table cannot be read.
    fn these(pids: &[u32]) -> impl Future<Output = Option<Vec<Row>>> + Send;

    /// Whether this system can run another program in this very process ([`Self::replace_self`]).
    const REPLACES_SELF: bool;

    /// Runs `program` with `args` in this very process, its id, environment and folder kept:
    /// returns only when that fails, with why.
    fn replace_self(program: &OsStr, args: &[OsString]) -> io::Error;
}

/// A program in a terminal of its own: what it prints read as it comes, what is typed written,
/// its size told, and its whole tree stopped with it.
pub(crate) trait Pty: Sized + Debug + Send {
    /// Opens a terminal of `opening.size` and starts its program in it.
    fn open(opening: &Opening) -> impl Future<Output = Result<Self, ProcessError>> + Send;

    /// The program's process id, for the log.
    fn id(&self) -> Option<u32>;

    /// Runs until the program's tree is gone and its output read: how it ended.
    fn run<S: Sink + Send>(
        self,
        control: mpsc::Receiver<Control>,
        sink: S,
    ) -> impl Future<Output = Result<Exit, ProcessError>> + Send;

    /// The body of the daemon's hidden command a terminal starts (`pty::EXEC_COMMAND`), where
    /// the system needs one: it returns only when it fails, with the error to print.
    fn exec(args: Vec<OsString>) -> io::Error;
}
