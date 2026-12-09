//! The process adapter, layer 2 (AGENTS.md R3): a program started from literal argv with exactly
//! the environment it is given (S3), at the root of a tree of its own, stopped as that tree
//! (asked to end, then ended 3 s later) and killed with it should its owner go first, so nothing
//! it started outlives it. What a tree, a terminal and the process table are on one system is
//! its `os` module's alone (R6: on Unix a process group, rustix's safe calls, P5). Every wake is an event (an exit, output, a stop); the only timers
//! are one deadline a run and one grace a stop (E5), and the few short pauses of a start the
//! system says is busy (`spawn.rs`: a program written a moment before, Linux's ETXTBSY).
//!
//! - [`run`]: one bounded run (git, version probes, `ps`): input written, the head of the
//!   output and the tail of the error output read, one deadline;
//! - [`launch`]: a long-lived child spoken to over stdio (a harness) and its [`Life`];
//! - [`stop_left_group`]: a group an earlier run left, stopped as the daemon's own are;
//! - [`detach`]: the one program meant to outlive its starter (`serve`, started by `acp`);
//! - [`pty`]: a program in a pseudo-terminal of its own, read and written as its end is ready,
//!   stopped with its tree;
//! - [`table`]: the machine's processes, and [`ask_to_end`], [`asked_to_end`]: a stop from
//!   outside, sent and heard; [`replace_self`]: this process become another program.
//!
//! No harness is named here (D1).

mod capture;
mod detach;
mod error;
mod group;
mod launch;
mod left;
mod os;
mod program;
pub mod pty;
mod run;
mod spawn;
pub mod table;

pub use detach::{Detached, FirstLine, detach};
pub use error::ProcessError;
pub use group::STOP_GRACE;
pub use launch::{Finished, Launch, Launched, Life, launch};
pub use left::stop_left_group;
pub use program::{Exit, Program, Signal};
pub use run::{Ended, Output, Run, run};

/// Asks the process `pid`, not a child of this one, to end as a stop from outside does (the
/// daemon's `stop` of a running `serve`).
///
/// # Errors
/// What the system said (gone, not this user's).
pub fn ask_to_end(pid: u32) -> std::io::Result<()> {
    <os::Native as os::Processes>::ask_to_end(pid)
}

/// Whether this system can run another program in this very process ([`replace_self`]): Unix
/// can, Windows cannot.
pub const REPLACES_SELF: bool = <os::Native as os::Processes>::REPLACES_SELF;

/// Runs `program` with `args` in this very process, its id, environment and folder kept (the
/// daemon's restart: `exec` on Unix). Returns only when that fails, with why; on a system that
/// cannot ([`REPLACES_SELF`] false), at once.
#[must_use]
pub fn replace_self(program: &std::ffi::OsStr, args: &[std::ffi::OsString]) -> std::io::Error {
    <os::Native as os::Processes>::replace_self(program, args)
}

/// Waits until the system asks this process to end (a stop, an interrupt); false at once when
/// that cannot be listened for.
pub async fn asked_to_end() -> bool {
    <os::Native as os::Processes>::asked_to_end().await
}
