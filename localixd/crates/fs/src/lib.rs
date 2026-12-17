//! The file system adapter, layer 2 (AGENTS.md R3): this machine's files as the daemon reads and
//! watches them, depending on `localixd-contracts` and its vendors only (tokio, notify, sha2; tar, flate2, bzip2
//! and zip for a build's archive).
//!
//! - [`bounded`]: every read off the async threads (async-spawn-blocking), given up on at its
//!   deadline (the daemon's 2 s), so a path that never answers holds only its caller.
//! - [`tree`]: a folder listed by `lstat` (links listed, never followed, S2), a file read whole
//!   or hashed as a stream, the real path a guard checks.
//! - [`session`]: harness session files: which file a path is, bytes read at an offset of one
//!   open file, the hash of the bytes before an offset.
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
//! lines out of bytes, events folded into changes and their due moments) is `localixd-files`'s:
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

pub use bounded::{bounded, bounded_stop};
pub use copy::{COPY_BYTES, COPY_DEPTH, COPY_ENTRIES};
pub use error::Error;

/// Bytes as lowercase hexadecimal, as Node's `digest('hex')` writes a hash.
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len().saturating_mul(2));
    for &byte in bytes {
        out.push(char::from(DIGITS[usize::from(byte >> 4)]));
        out.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    out
}
