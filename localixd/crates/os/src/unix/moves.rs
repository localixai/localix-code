//! [`PrivateFiles::move_new`] on Unix: `renameatx_np` with `RENAME_EXCL` on macOS and
//! `renameat2` with `RENAME_NOREPLACE` on Linux, one step that refuses when the new name is
//! taken. Elsewhere, and on a disk that has no such step (some network and FUSE file systems
//! answer that they do not support it), the new name is looked for and the plain rename made
//! only when it is free.
//!
//! [`PrivateFiles::move_new`]: crate::PrivateFiles::move_new

use std::fs;
use std::io;
use std::path::Path;

pub(super) fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(any(target_vendor = "apple", target_os = "linux", target_os = "android"))]
    {
        use rustix::fs::{CWD, RenameFlags, renameat_with};
        use rustix::io::Errno;
        match renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE) {
            Ok(()) => return Ok(()),
            Err(Errno::NOTSUP | Errno::INVAL | Errno::NOSYS) => {}
            Err(error) => return Err(error.into()),
        }
    }
    if fs::symlink_metadata(to).is_ok() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "something is there already",
        ));
    }
    fs::rename(from, to)
}
