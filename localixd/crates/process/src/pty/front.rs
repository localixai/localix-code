//! The process in front of a terminal: the one its terminal gives the keyboard to (the system's
//! terminal says which, `os::Pty`) and its arguments and folder, as the system says them
//! (sysinfo, by its id, on every system), with how the terminal takes typing at that moment
//! (its modes, where the system has them). What it says is read, never trusted: arguments
//! that are not text are made text, and at most [`ARGS`] of them are kept (S6).

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

/// The most arguments read of the process in front.
pub const ARGS: usize = 64;

/// The process in front of a terminal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Foreground {
    /// Its process id, its group's.
    pub pid: u32,
    /// Its arguments, the program first; empty when the system would not say them (it is gone).
    pub argv: Vec<String>,
    /// The folder it works in, when the system says it.
    pub cwd: Option<String>,
    /// How the terminal takes typing now; none where the system does not say (Windows).
    pub typing: Option<Typing>,
}

/// How a terminal takes typing: whether it shows what is typed (echo), and whether it gathers
/// whole lines before its program reads them (canonical mode; a full-screen program or a
/// shell's own line editor takes each key itself).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Typing {
    /// What is typed is shown.
    pub shown: bool,
    /// Lines are gathered whole.
    pub by_line: bool,
}

impl Typing {
    /// Whether a line is read that is not shown: how a password is asked for.
    #[must_use]
    pub const fn hidden(self) -> bool {
        !self.shown && self.by_line
    }
}

/// What the system says of the process `pid` (a group's leader), read anew; its id alone when
/// the system cannot be read.
pub(crate) fn read(system: &mut Option<System>, pid: u32) -> Foreground {
    let Some(system) = system else {
        return Foreground {
            pid,
            argv: Vec::new(),
            cwd: None,
            typing: None,
        };
    };
    let id = sysinfo::Pid::from_u32(pid);
    let what = ProcessRefreshKind::nothing()
        .with_cmd(UpdateKind::Always)
        .with_cwd(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&[id]), true, what);
    let process = system.process(id);
    let argv = process.map(|process| {
        (process.cmd().iter().take(ARGS))
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    });
    let cwd = process
        .and_then(sysinfo::Process::cwd)
        .map(|cwd| cwd.to_string_lossy().into_owned());
    Foreground {
        pid,
        argv: argv.unwrap_or_default(),
        cwd,
        typing: None,
    }
}
