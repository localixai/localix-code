//! A junction: a folder that leads to another folder on this machine by its absolute path, made by
//! any user (a symbolic link to a folder needs an administrator, or Developer Mode). It is an empty
//! folder given a mount point's reparse data: the target as the system names it (`\??\C:\...`)
//! and as a person reads it (`C:\...`).

use std::fs::{self, OpenOptions};
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::os::windows::fs::OpenOptionsExt as _;
use std::os::windows::io::AsRawHandle as _;
use std::path::{Path, PathBuf};
use std::ptr;

use windows_sys::Win32::Foundation::GENERIC_WRITE;
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::FSCTL_SET_REPARSE_POINT;

/// The tag of a junction (`IO_REPARSE_TAG_MOUNT_POINT`), whose binding sits in a feature of
/// thousands of other constants, so it is written here.
const IO_REPARSE_TAG_MOUNT_POINT: u32 = 0xA000_0003;

use super::handle::check;

/// The bytes of a mount point's reparse data before its names: the tag, the data's length, a
/// reserved word, then the offset and length of each of the two names.
const HEAD: usize = 16;

/// A new junction `at` that leads to the folder `to`; `at` must not be there. A junction that
/// cannot be given its target is removed again.
pub(super) fn make(to: &Path, at: &Path) -> io::Result<()> {
    let target = absolute(to)?;
    fs::create_dir(at)?;
    let made = point(&target, at);
    if made.is_err() {
        drop(fs::remove_dir(at));
    }
    made
}

/// `to` as an absolute path without the `\\?\` that canonical paths carry.
fn absolute(to: &Path) -> io::Result<PathBuf> {
    let real = fs::canonicalize(to)?;
    let text = real.to_string_lossy();
    Ok(text
        .strip_prefix(r"\\?\")
        .map_or_else(|| real.clone(), PathBuf::from))
}

/// Gives the empty folder `at` the reparse data that leads to `target`.
fn point(target: &Path, at: &Path) -> io::Result<()> {
    let printed: Vec<u16> = target.as_os_str().encode_wide().collect();
    let named: Vec<u16> = r"\??\"
        .encode_utf16()
        .chain(printed.iter().copied())
        .collect();
    let bytes = |units: usize| u16::try_from(units.saturating_mul(2)).ok();
    let (Some(named_bytes), Some(printed_bytes)) = (bytes(named.len()), bytes(printed.len()))
    else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "a target too long",
        ));
    };
    // The names, each followed by a nul the lengths do not count.
    let both_bytes = named_bytes
        .checked_add(printed_bytes)
        .and_then(|sum| sum.checked_add(4))
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "a target too long"))?;
    let data_length = both_bytes
        .checked_add(8)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "a target too long"))?;
    let mut buffer: Vec<u8> = Vec::with_capacity(HEAD + usize::from(both_bytes));
    buffer.extend_from_slice(&IO_REPARSE_TAG_MOUNT_POINT.to_le_bytes());
    buffer.extend_from_slice(&data_length.to_le_bytes());
    buffer.extend_from_slice(&0_u16.to_le_bytes());
    buffer.extend_from_slice(&0_u16.to_le_bytes());
    buffer.extend_from_slice(&named_bytes.to_le_bytes());
    buffer.extend_from_slice(&named_bytes.saturating_add(2).to_le_bytes());
    buffer.extend_from_slice(&printed_bytes.to_le_bytes());
    for unit in named.iter().chain(&[0]).chain(&printed).chain(&[0]) {
        buffer.extend_from_slice(&unit.to_le_bytes());
    }
    let folder = OpenOptions::new()
        .access_mode(GENERIC_WRITE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(at)?;
    let length = u32::try_from(buffer.len())
        .map_err(|_too_long| io::Error::new(io::ErrorKind::InvalidInput, "a target too long"))?;
    let mut returned = 0_u32;
    // SAFETY: the folder's handle is open for writing; `buffer` holds `length` bytes of a mount
    // point's reparse data; nothing is read back.
    check(unsafe {
        DeviceIoControl(
            folder.as_raw_handle(),
            FSCTL_SET_REPARSE_POINT,
            buffer.as_ptr().cast(),
            length,
            ptr::null_mut(),
            0,
            &raw mut returned,
            ptr::null_mut(),
        )
    })
}
