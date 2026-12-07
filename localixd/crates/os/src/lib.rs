//! The system, under the adapters (AGENTS.md R6): what one operating system does differently from
//! another, as ports, each with one implementation per system, composed here once as [`Native`].
//! Every other crate names a port and [`Native`], never a system: a new system is a new module
//! here (and in the adapters' own `os` modules), never a change above.
//!
//! - [`PrivateFiles`]: files and folders that are their owner's alone (S4), a file's identity,
//!   reads at an offset, what is executable, a link to a folder;
//! - [`Places`]: the person's home, the daemon's own folder, the cache, the base environment;
//! - [`Shell`]: the person's shell, how a terminal's shell says its marks, the login `PATH`, a
//!   script line, the console's width.
//!
//! Blocking calls of std's file system only: an async caller runs them where it may block.

mod files;
mod places;
mod shell;

#[cfg(unix)]
mod unix;

pub use files::{FileId, PrivateFiles};
pub use places::Places;
pub use shell::{Marked, Shell};

/// Every port as this system implements it, chosen once, here.
#[cfg(unix)]
pub use unix::Unix as Native;
