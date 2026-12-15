//! [`PrivateFiles::move_new`] on Windows: `MoveFileExW` without `MOVEFILE_REPLACE_EXISTING`,
//! one step that refuses when the new name is taken (std's rename replaces a file there).
//!
//! [`PrivateFiles::move_new`]: crate::PrivateFiles::move_new

use std::io;
use std::path::Path;

use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

use super::handle::{check, wide_os};

pub(super) fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (wide_os(from.as_os_str()), wide_os(to.as_os_str()));
    // SAFETY: both are nul-ended UTF-16 paths alive for the call; no flag asks to replace or
    // copy, so the call only moves within the volume or refuses.
    check(unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) })
}
