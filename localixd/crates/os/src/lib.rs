//! The system, under the adapters (AGENTS.md R6): what one operating system does differently from
//! another, as ports, each with one implementation per system, composed here once as [`Native`].
//! Every other crate names a port and [`Native`], never a system: a new system is a new module
//! here (and in the adapters' own `os` modules), never a change above.
//!
//! - [`PrivateFiles`]: files and folders that are their owner's alone (S4), a file's identity,
//!   what is executable, a link to a folder;
//! - [`CheckedPaths`]: a file reached by a path that was checked, no link on it followed;
//! - [`Places`]: the person's home, the daemon's own folder, the cache, the base environment;
//! - [`Machine`]: what the machine is (kernel, host, processors, memory, its names);
//! - [`Shell`]: the person's shell, how a terminal's shell says its marks, the login `PATH`, a
//!   script line, the console's width;
//! - [`Trash`]: the person's trash, where a deleted file waits to be put back;
//! - [`Tools`]: which file git is run as.
//!
//! Beside the ports, [`RemoveOnDrop`]: a file being written, gone when its writer gives up.
//!
//! Blocking calls of std's file system only: an async caller runs them where it may block. On
//! Windows the module `windows` also holds the safe pieces the adapters' own Windows sides are
//! made of (a job, a pseudo console, an owner-only pipe), so the system's raw calls are written
//! in one place (P5); on Unix `sockets` holds the one such piece std has no call for.

mod checked;
mod files;
mod machine;
mod places;
mod shell;
mod tools;
mod trash;
mod unfinished;

#[cfg(unix)]
mod unix;
#[cfg(windows)]
#[expect(
    unsafe_code,
    reason = "Windows is reached through its raw bindings, in this module alone (AGENTS.md P5)"
)]
pub mod windows;

pub use checked::{CheckedPaths, Entry, EntryKind};
pub use files::{FileId, PrivateFiles};
pub use machine::{Machine, MachineSaid};
pub use places::{BrowserFolder, PathStyle, Places};
pub use shell::{LOGIN_ENV_END, LOGIN_ENV_START, Marked, Shell};
pub use tools::Tools;
pub use trash::Trash;
pub use unfinished::RemoveOnDrop;

/// Every port as this system implements it, chosen once, here.
#[cfg(unix)]
pub use unix::Unix as Native;
#[cfg(unix)]
pub use unix::sockets;
/// Every port as this system implements it, chosen once, here.
#[cfg(windows)]
pub use windows::Windows as Native;
