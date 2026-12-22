//! The file system adapter, layer 2 (AGENTS.md R3): this machine's files as the daemon reads and
//! watches them, depending on `localixd-contracts`, the system's ports (`localixd-os`) and its vendors
//! only (tokio, notify, sha2; tar, flate2, bzip2 and zip for a build's archive).
//!
//! - [`bounded`]: every read off the async threads (async-spawn-blocking), given up on at its
//!   deadline (the daemon's 2 s), so a path that never answers holds only its caller.
//! - [`tree`]: a folder listed by `lstat` (links listed, never followed, S2), a file read whole
//!   or hashed as a stream, the real path a guard checks.
//! - [`session`]: harness session files: one found by its session's id, and its print (which file
//!   it is and the hash of its last bytes, of one open file).
//! - [`view`]: what harness detection may look at (list, follow links, stat, first bytes).
//! - [`command`]: where a command a harness needs is found on PATH.
//! - [`write`], [`entries`]: the changes `files/write`, `/mkdir`, `/rename`, `/delete` make: a
//!   file replaced atomically, its mode kept; folders made, entries moved and deleted, never
//!   followed.
//! - [`git_dir`]: what a folder's `.git` is, from the files alone.
//! - [`watch`]: `FSEvents` and inotify watches, never a polling one (E5), reporting into the
//!   shell's bounded mailbox.
//! - [`append`]: a log file kept bounded, moved aside once to `<file>.1` (the daemon's log,
//!   `access.log`).
//! - [`builds`]: the folders `harness add` unpacks a build into: made fresh and private, checked
//!   to hold nothing outside them, moved into place; a private file replaced whole.
//! - [`archive`]: a build's archive, its members listed for the registry's checks, then
//!   unpacked by the daemon itself, never through a link.
//!
//! What any answer means (paths kept inside a root, the order of a listing, text or binary,
//! events folded into changes and their due moments) is `localixd-files`'s:
//! the shell composes the two.

pub mod append;
pub mod archive;
mod bounded;
pub mod builds;
pub mod command;
mod copy;
pub mod entries;
mod error;
pub mod git_dir;
mod os;
pub mod session;
pub mod tree;
pub mod view;
pub mod watch;
pub mod write;

pub use bounded::{bounded, bounded_stop, to_end};
pub use copy::{COPY_BYTES, COPY_DEPTH, COPY_ENTRIES};
pub use error::Error;
use localixd_contracts::wire::hex::encode as hex;

/// A small text file read whole, blocking; none when there is no such file.
///
/// # Errors
/// What the system said of a file that is there and cannot be read, or holds no UTF-8.
pub fn read_text(path: &std::path::Path) -> std::io::Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}
