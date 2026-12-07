//! The small pieces every Windows call here shares: a call's `BOOL` read as a result with the
//! thread's last error, text and paths as the nul-ended UTF-16 the system takes, and a handle
//! the system gave taken into std's owner.

use std::ffi::OsStr;
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::os::windows::io::{FromRawHandle as _, OwnedHandle};
use std::path::Path;

use windows_sys::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::core::BOOL;

/// A call that says success by a non-zero `BOOL`: its failure is the thread's last error.
pub(crate) fn check(said: BOOL) -> io::Result<()> {
    if said == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// `text` as the system takes it: UTF-16, nul-ended.
pub(crate) fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// `text` as the system takes it, from std's own text of the system.
pub(crate) fn wide_os(text: &OsStr) -> Vec<u16> {
    text.encode_wide().chain(std::iter::once(0)).collect()
}

/// `path` as the system takes it.
pub(crate) fn wide_path(path: &Path) -> Vec<u16> {
    wide_os(path.as_os_str())
}

/// A handle a call returned, owned from here on; the thread's last error when it is none.
///
/// # Safety
/// `handle` was returned by the system for this process and is owned by nothing else.
pub(crate) unsafe fn owned(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the caller's promise: a live handle nothing else owns.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}
