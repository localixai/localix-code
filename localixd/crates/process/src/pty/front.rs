//! The process in front of a terminal: the group its terminal gives the keyboard to
//! (`tcgetpgrp` on its end, a safe call, P5) and that group leader's arguments and folder, as
//! the system says them (sysinfo, by its id). What it says is read, never trusted: arguments
//! that are not text are made text, and at most [`ARGS`] of them are kept (S6).

use std::os::fd::AsFd;

use rustix::process::Pid;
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
}

/// The group in front of the terminal whose end is `end`; none when the system does not say
/// (its program has not taken it yet, or its other end is gone).
pub(super) fn group(end: impl AsFd) -> Option<Pid> {
    rustix::termios::tcgetpgrp(end).ok()
}

/// What the system says of the leader of group `group`, read anew; its id alone when the system
/// cannot be read.
pub(super) fn read(system: &mut Option<System>, group: Pid) -> Foreground {
    let pid = group.as_raw_nonzero().get().unsigned_abs();
    let Some(system) = system else {
        return Foreground {
            pid,
            argv: Vec::new(),
            cwd: None,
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
    }
}
