//! [`ProcessTree`] on Windows: a child's job, which holds everything the child starts, however
//! deep, and ends it all when the daemon goes, even killed without a word (S3, S6). The child
//! starts suspended at the head of a process group of its own and runs only once it is in its
//! job, so nothing it starts escapes by being quick. A stop asks the group to end by a Ctrl-Break,
//! while its leader still runs (the id a Ctrl-Break names must be a group's: a leader gone may
//! leave the id to nothing, and the event would reach this console's every process), then ends
//! the job; a Ctrl-Break that cannot be sent (this process has no console) ends it at once. A
//! child its job ended reads as killed.

use std::collections::BTreeMap;
use std::os::windows::io::AsHandle as _;
use std::process::ExitStatus;

use localixd_os::windows::command;
use localixd_os::windows::job::{self, DETACHED_FLAGS, KILLED, LEAD_FLAGS};
use localixd_os::windows::process::Process;
use tokio::process::Child;

use crate::os::ProcessTree;
use crate::program::Exit;

/// How a process that ended with `code` ended: killed when its job ended it, else its code.
pub(crate) fn exit(code: u32) -> Exit {
    if code == KILLED {
        Exit::Killed(None)
    } else {
        Exit::Code(code.cast_signed())
    }
}

/// A child's job and the child that leads it.
#[derive(Debug)]
pub(crate) struct Job {
    job: job::Job,
    leader: Process,
}

impl ProcessTree for Job {
    fn prepare() {}

    fn command(
        file: &std::ffi::OsStr,
        args: &[std::ffi::OsString],
        env: &[(std::ffi::OsString, std::ffi::OsString)],
    ) -> tokio::process::Command {
        // Names that are not Unicode are started by std as they are, found as std finds one.
        let words: Option<Vec<String>> = std::iter::once(file)
            .chain(args.iter().map(std::ffi::OsString::as_os_str))
            .map(|word| word.to_str().map(str::to_owned))
            .collect();
        let env: Option<BTreeMap<String, String>> = env
            .iter()
            .map(|(name, value)| Some((name.to_str()?.to_owned(), value.to_str()?.to_owned())))
            .collect();
        let launch = words
            .zip(env)
            .and_then(|(words, env)| command::resolve(&words, &env));
        let Some(launch) = launch else {
            let mut command = tokio::process::Command::new(file);
            command.args(args);
            return command;
        };
        let mut command = tokio::process::Command::new(&launch.program);
        command.args(&launch.args);
        if let Some(raw) = &launch.raw {
            command.raw_arg(raw);
        }
        command
    }

    fn lead(command: &mut tokio::process::Command) {
        command.creation_flags(LEAD_FLAGS);
    }

    fn detach(command: &mut tokio::process::Command) {
        command.creation_flags(DETACHED_FLAGS);
    }

    fn of(child: &Child) -> Option<Self> {
        let pid = child.id()?;
        let leader = Process::open(pid).ok()?;
        let job = job::Job::new().ok()?;
        job.assign(leader.as_handle()).ok()?;
        // Suspended until here: what it starts is in the job from its first instruction. One
        // that cannot be let run is not a tree, and its owner kills it.
        job::resume(pid).ok()?;
        Some(Self { job, leader })
    }

    fn left(_id: u32) -> Option<Self> {
        // A job ends everything in it when the daemon that held it goes, however it went:
        // nothing of an earlier run is left to stop.
        None
    }

    fn terminate(&self) -> bool {
        if !self.alive() {
            return false;
        }
        let asked = self.leader.running() && job::ctrl_break(self.leader.id()).is_ok();
        if !asked {
            drop(self.job.terminate());
        }
        true
    }

    fn kill(&self) -> bool {
        let any = self.alive();
        drop(self.job.terminate());
        any
    }

    fn alive(&self) -> bool {
        self.job.active().is_some_and(|count| count > 0)
    }

    fn disarm(&self) {
        drop(self.job.disarm());
    }

    fn exit(status: ExitStatus) -> Exit {
        status
            .code()
            .map_or(Exit::Killed(None), |code| exit(code.cast_unsigned()))
    }

    fn killed() -> Exit {
        Exit::Killed(None)
    }
}
