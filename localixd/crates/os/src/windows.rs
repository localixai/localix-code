//! Windows: every port of this crate as Windows has it, and the pieces of the system the
//! adapters' own Windows sides are made of. The daemon's files and folders are its owner's alone
//! by their access lists (S4), a file is its volume and index, the person's places are
//! `USERPROFILE` and `LOCALAPPDATA`, their shell is PowerShell made to say its marks.
//!
//! This module is the one place of the workspace but the terminal library's adapter where
//! `unsafe` is written (AGENTS.md P5): Windows is reached through its raw bindings
//! (`windows-sys`), and every block says why it holds (`// SAFETY:`). What leaves it is safe:
//!
//! - [`job`]: a tree of processes as a job object, a suspended child let run, a Ctrl-Break;
//! - [`process`]: one process by its handle, its end as an event;
//! - [`pipe`]: named pipes only their owner may use, and the name that stands for a path;
//! - [`console`]: a pseudo console and a program started in it;
//! - [`command`]: a program's argv as Windows' one command line.

pub mod batch;
mod checked;
pub mod command;
pub mod console;
mod files;
mod handle;
pub mod job;
mod junction;
mod machine;
mod moves;
pub mod pipe;
mod places;
pub mod process;
mod security;
mod shell;
mod tools;
mod trash;

/// The Windows implementation of every port.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Windows;
