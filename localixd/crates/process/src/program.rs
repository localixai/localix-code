//! What is started: a program by literal argv, never a shell (S3), with exactly the environment
//! it is given and nothing inherited, in a folder.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::ExitStatus;

use crate::os::{ProcessTree as _, Tree};

/// A program and how it is started.
#[derive(Debug, Clone, PartialEq, Eq)]
#[must_use]
pub struct Program {
    file: OsString,
    args: Vec<OsString>,
    env: Vec<(OsString, OsString)>,
    cwd: Option<PathBuf>,
}

impl Program {
    /// `program`, found on the `PATH` of its environment when it is not a path, with no
    /// arguments, an empty environment, in the daemon's folder.
    pub fn new(program: impl Into<OsString>) -> Self {
        Self {
            file: program.into(),
            args: Vec::new(),
            env: Vec::new(),
            cwd: None,
        }
    }

    /// The same program with these arguments after its others.
    pub fn args<S: AsRef<OsStr>>(mut self, args: impl IntoIterator<Item = S>) -> Self {
        self.args
            .extend(args.into_iter().map(|arg| arg.as_ref().to_owned()));
        self
    }

    /// The same program with these variables in its environment, after the others; it is given
    /// no other (the daemon's own is read once at start and passed down where it belongs).
    pub fn env<K: AsRef<OsStr>, V: AsRef<OsStr>>(
        mut self,
        vars: impl IntoIterator<Item = (K, V)>,
    ) -> Self {
        self.env.extend(
            vars.into_iter()
                .map(|(name, value)| (name.as_ref().to_owned(), value.as_ref().to_owned())),
        );
        self
    }

    /// The same program, started in `folder`.
    pub fn cwd(mut self, folder: impl Into<PathBuf>) -> Self {
        self.cwd = Some(folder.into());
        self
    }

    /// The program's name, for an error.
    #[must_use]
    pub fn name(&self) -> String {
        self.file.to_string_lossy().into_owned()
    }

    /// The command that starts it at the root of a tree of its own (`os::ProcessTree::lead`),
    /// its leader killed should the handle be dropped.
    pub(crate) fn command(&self) -> tokio::process::Command {
        let mut command = tokio::process::Command::new(&self.file);
        command
            .args(&self.args)
            .env_clear()
            .envs(self.env.iter().map(|(name, value)| (name, value)))
            .kill_on_drop(true);
        Tree::lead(&mut command);
        if let Some(folder) = &self.cwd {
            command.current_dir(folder);
        }
        command
    }
}

/// How a process ended, the same on every system: nothing above this crate branches on how one
/// system says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    /// It exited with this code.
    Code(i32),
    /// It was ended from outside before it could exit with a code of its own; with the number
    /// the system names the cause by, where it has one.
    Killed(Option<Signal>),
}

/// The number a system names what ended a process by (a Unix signal): carried to a client as it
/// is (`_ai.localix/terminals/ended`'s `signal`), never read here or above.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Signal(i32);

impl Signal {
    /// The system's number `number`.
    pub(crate) const fn new(number: i32) -> Self {
        Self(number)
    }

    /// The system's number, for the wire.
    #[must_use]
    pub const fn number(self) -> i32 {
        self.0
    }
}

impl From<ExitStatus> for Exit {
    fn from(status: ExitStatus) -> Self {
        Tree::exit(status)
    }
}
