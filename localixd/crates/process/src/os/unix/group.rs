//! [`ProcessTree`] on Unix: a child starts at the head of a process group of its own
//! (`process_group(0)` through std, no `pre_exec`: P5), so it is stopped with everything it
//! started, however deep (S3, S6): SIGTERM asks the group to end, SIGKILL ends it, and a signal
//! of 0 asks whether any member is there (rustix's safe `kill_process_group`). A child's end is its
//! code, or the signal that ended it.

use std::os::unix::process::ExitStatusExt as _;
use std::process::ExitStatus;

use rustix::process::{Pid, Signal, kill_process_group, test_kill_process_group};
use tokio::process::Child;

use crate::os::ProcessTree;
use crate::program::{self, Exit};

/// A child's process group, by its id (its leader's pid).
#[derive(Debug)]
pub(crate) struct Group {
    id: Pid,
}

impl Group {
    /// Whether `signal` reached any member; false once nothing is left (ESRCH).
    pub(crate) fn signal(&self, signal: Signal) -> bool {
        kill_process_group(self.id, signal).is_ok()
    }
}

impl ProcessTree for Group {
    fn prepare() {
        super::signals::children_get_default_signals();
    }

    fn command(
        file: &std::ffi::OsStr,
        args: &[std::ffi::OsString],
        _env: &[(std::ffi::OsString, std::ffi::OsString)],
    ) -> tokio::process::Command {
        let mut command = tokio::process::Command::new(file);
        command.args(args);
        command
    }

    fn lead(command: &mut tokio::process::Command) {
        command.process_group(0);
    }

    fn detach(_command: &mut tokio::process::Command) {
        // A group of its own already (`lead`): no signal to its starter's group reaches it.
    }

    fn of(child: &Child) -> Option<Self> {
        Self::left(child.id()?)
    }

    fn left(id: u32) -> Option<Self> {
        Some(Self {
            id: Pid::from_raw(i32::try_from(id).ok()?)?,
        })
    }

    fn terminate(&self) -> bool {
        self.signal(Signal::TERM)
    }

    fn kill(&self) -> bool {
        self.signal(Signal::KILL)
    }

    fn alive(&self) -> bool {
        test_kill_process_group(self.id).is_ok()
    }

    fn disarm(&self) {}

    fn exit(status: ExitStatus) -> Exit {
        status.code().map_or_else(
            || Exit::Killed(status.signal().map(program::Signal)),
            Exit::Code,
        )
    }

    fn killed() -> Exit {
        Exit::Killed(Some(program::Signal(Signal::KILL.as_raw())))
    }
}
