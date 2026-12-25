//! The shell's half of `_ai.localix/files/*`: a [`FilesCall`] the core gated and serialized,
//! carried out with the file system adapter (`localixd-fs`) and decided by `localixd-files`.
//!
//! - [`ops`]: list, read, write, mkdir, rename, delete, each one blocking call off the async
//!   threads (async-spawn-blocking), its path kept inside the root and out of the daemon's own
//!   folder first ([`place`], S2).
//! - [`search`]: the listings searches share ([`FilesLink`], one task that owns them, P2),
//!   read from `git ls-files` when the root is in a repository, else by a walk.
//! - [`follow`]: the roots followed for `_ai.localix/files/watch`, and the git folder above a
//!   root that does not hold its own, watched with it (the watches' task, `crate::watch`).
//! - [`project`]: a folder opened as a project, and its project's root.
//! - [`reading`]: a file found for a device that reads it on the go, over a stream of its own.
//! - [`failure`]: what a client is told when a call is refused, and the words when it fails.

pub mod failure;
pub mod follow;
pub mod ops;
pub mod place;
pub mod project;
pub mod reading;
pub mod search;

#[cfg(test)]
mod tests;

use localixd_core::files::CHANGE_DEADLINE;
use localixd_core::{FilesCall, FilesDone, FilesFailure, FilesOp};
use localixd_files::bounded::READ_DEADLINE;

pub use search::FilesLink;

/// Carries out `call` and says what it did, or why not. After a change, every search listing
/// is read again on its next search (`FilesLink::forget`), whether the change was made or not.
/// A change that puts something in the root is answered once it has really ended, however late:
/// the core sends the next in that folder only then, and answers the client in time by itself.
///
/// # Errors
/// A refusal the client is told (`FilesFailure::Refused`), or the machine's failure.
pub async fn carry(link: &FilesLink, call: FilesCall) -> Result<FilesDone, FilesFailure> {
    let FilesCall { root, op } = call;
    let changes = op.changes();
    let place = link.place(root);
    let done = match op {
        FilesOp::List { path } => {
            ops::blocking(READ_DEADLINE, move || ops::list(&place, path.as_str())).await
        }
        FilesOp::Read { path, read } => {
            ops::blocking_stop(READ_DEADLINE, move |stop| {
                ops::read(&place, path.as_str(), read, &stop)
            })
            .await
        }
        FilesOp::Write {
            path,
            content,
            base,
        } => {
            let bytes = content.into_bytes();
            ops::change(CHANGE_DEADLINE, move |_stop| {
                ops::write(&place, path.as_str(), &bytes, base.as_deref())
            })
            .await
        }
        FilesOp::Mkdir { path } => {
            ops::change(CHANGE_DEADLINE, move |_stop| {
                ops::mkdir(&place, path.as_str())
            })
            .await
        }
        FilesOp::Rename { from, to } => {
            ops::change(CHANGE_DEADLINE, move |_stop| {
                ops::rename(&place, from.as_str(), to.as_str())
            })
            .await
        }
        FilesOp::Copy { from, to } => {
            ops::change(CHANGE_DEADLINE, move |stop| {
                ops::copy(&place, from.as_str(), to.as_str(), &stop)
            })
            .await
        }
        // It puts nothing anywhere, so it waits for no other change.
        FilesOp::Delete {
            path,
            recursive,
            trash,
        } => {
            ops::blocking(CHANGE_DEADLINE, move || {
                ops::delete(&place, path.as_str(), recursive, trash)
            })
            .await
        }
        FilesOp::Search { query, limit } => search::search(link, place, &query, limit).await,
    };
    if changes {
        link.forget().await;
    }
    done
}
