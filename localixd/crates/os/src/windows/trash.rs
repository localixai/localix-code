//! [`Trash`] on Windows: the Recycle Bin, through the shell's file operation with undo allowed
//! (`SHFileOperationW`, `FOF_ALLOWUNDO`), with no window, question or progress of its own: the
//! daemon has none to show, and its client asked the person first. The shell deletes for good
//! what its Recycle Bin cannot hold, without a word when asked for no questions, so only an
//! entry on a fixed drive (the ones with a Recycle Bin) is sent: one on a removable drive or a
//! network share is refused, never lost.

use std::collections::BTreeMap;
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::path::Path;

use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumePathNameW};
use windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED;
use windows_sys::Win32::UI::Shell::{
    FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW,
    SHFileOperationW,
};

use super::Windows;
use crate::trash::Trash;

/// The longest volume path the system writes, in UTF-16 units, its nul included.
const VOLUME: usize = 1024;

impl Trash for Windows {
    fn trash(path: &Path, _env: &BTreeMap<String, String>) -> io::Result<()> {
        std::fs::symlink_metadata(path)?;
        let absolute = std::path::absolute(path)?;
        let mut wide: Vec<u16> = absolute.as_os_str().encode_wide().collect();
        if wide.contains(&0) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "a path with a nul",
            ));
        }
        wide.push(0);
        if !on_fixed_drive(&wide)? {
            return Err(io::Error::other(
                "this drive has no Recycle Bin, so the entry is left where it is",
            ));
        }
        // The operation takes a list of paths, each ended by a nul and the list by one more.
        wide.push(0);
        let mut operation = SHFILEOPSTRUCTW {
            hwnd: std::ptr::null_mut(),
            wFunc: FO_DELETE,
            pFrom: wide.as_ptr(),
            pTo: std::ptr::null(),
            #[expect(
                clippy::cast_possible_truncation,
                reason = "the flags are the operation's 16 bits, each one under 0x10000"
            )]
            fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
            fAnyOperationsAborted: 0,
            hNameMappings: std::ptr::null_mut(),
            lpszProgressTitle: std::ptr::null(),
        };
        // SAFETY: `operation` is a valid SHFILEOPSTRUCTW for the call's whole length; `pFrom`
        // points to `wide`, a list of one path ended by two nuls, alive until the call returns;
        // the null pointers are the ones the call takes as absent (no window, no target, no
        // title), and asked for no name mappings it writes none.
        let said = unsafe { SHFileOperationW(&raw mut operation) };
        if said != 0 {
            return Err(io::Error::other(format!(
                "the Recycle Bin refused it (code {said:#x})"
            )));
        }
        if operation.fAnyOperationsAborted != 0 {
            return Err(io::Error::other("the move to the Recycle Bin was stopped"));
        }
        Ok(())
    }
}

/// Whether the path `wide` (nul-ended) is on a fixed drive, the kind with a Recycle Bin.
fn on_fixed_drive(wide: &[u16]) -> io::Result<bool> {
    let mut volume = [0_u16; VOLUME];
    #[expect(
        clippy::cast_possible_truncation,
        reason = "VOLUME is 1024, well within a u32"
    )]
    let length = VOLUME as u32;
    // SAFETY: `wide` is nul-ended and alive for the call; `volume` is a buffer of `length` units
    // the call writes at most that many into, its result nul-ended.
    let found = unsafe { GetVolumePathNameW(wide.as_ptr(), volume.as_mut_ptr(), length) };
    if found == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `volume` holds a nul-ended path the call above wrote.
    let kind = unsafe { GetDriveTypeW(volume.as_ptr()) };
    Ok(kind == DRIVE_FIXED)
}
