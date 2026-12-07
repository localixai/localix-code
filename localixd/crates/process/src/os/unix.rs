//! Unix (macOS and Linux): the process adapter's ports as these systems have them. A tree is a
//! process group (`group.rs`), stopped by SIGTERM then SIGKILL; the signals a stop relies on are
//! given back their default action before every child (`signals.rs`); the table is `/proc` or
//! `ps` (`table.rs`, `proc.rs`); a terminal is a PTY whose program leads its session (`pty.rs`).

mod group;
mod proc;
mod pty;
mod signals;
mod table;

pub(crate) use group::Group;
pub(crate) use pty::Terminal;

/// The Unix machine of processes ([`crate::os::Processes`]).
#[derive(Debug, Clone, Copy)]
pub(crate) struct Unix;
