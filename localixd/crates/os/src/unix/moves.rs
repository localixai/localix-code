//! [`CheckedPaths::move_new`] on Unix: `renameatx_np` with `RENAME_EXCL` on macOS and
//! `renameat2` with `RENAME_NOREPLACE` on Linux, one step that refuses when the new name is
//! taken. Elsewhere, and on a disk that has no such step (some network and FUSE file systems
//! answer that they do not support it), the new name is looked for and the plain rename made
//! only when it is free. Each name is one in a folder held open.
//!
//! [`CheckedPaths::move_new`]: crate::CheckedPaths::move_new

use std::ffi::OsStr;
use std::io;

use rustix::fd::BorrowedFd;
use rustix::fs::{AtFlags, renameat, statat};

/// Moves the name `moved` of the folder `from` to the free name `name` of the folder `to`.
pub(super) fn move_new(
    (from, moved): (BorrowedFd<'_>, &OsStr),
    (to, name): (BorrowedFd<'_>, &OsStr),
) -> io::Result<()> {
    #[cfg(any(target_vendor = "apple", target_os = "linux", target_os = "android"))]
    {
        use rustix::fs::{RenameFlags, renameat_with};
        use rustix::io::Errno;
        match renameat_with(from, moved, to, name, RenameFlags::NOREPLACE) {
            Ok(()) => return Ok(()),
            Err(Errno::NOTSUP | Errno::INVAL | Errno::NOSYS) => {}
            Err(error) => return Err(error.into()),
        }
    }
    if statat(to, name, AtFlags::SYMLINK_NOFOLLOW).is_ok() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "something is there already",
        ));
    }
    Ok(renameat(from, moved, to, name)?)
}
