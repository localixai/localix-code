//! The files harnesses keep their sessions in, as the daemon compares them at use: one found by
//! the harness's id under its folder (`find.rs`), and a file's print (which file it is and the
//! hash of its last bytes; a new device and number under the same path means it was replaced).
//! Blocking calls: each runs under [`crate::bounded`].

use std::io::{Read as _, Seek as _, SeekFrom};
use std::path::Path;

use localixd_os::{FileId, Native, PrivateFiles as _};

use sha2::{Digest, Sha256};

use crate::Error;

mod find;

pub use find::{FIND_DEPTH, FIND_ENTRIES, find};

/// `ENOENT` and `ENOTDIR`: no file there, which the core reads as a deletion.
fn absent(error: &std::io::Error) -> bool {
    matches!(
        error.kind(),
        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
    )
}

/// How many of a file's last bytes its [`Print`] hashes: the last 4 KiB.
pub const PRINT_SPAN: u64 = 4096;

/// Which file a path is and how it ends: what the daemon compares to tell whether a session's
/// file changed since it last looked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Print {
    /// Which file.
    pub id: FileId,
    /// Its size in bytes when opened.
    pub size: u64,
    /// SHA-256 of its last `min(size, PRINT_SPAN)` bytes, as read from that one open file.
    pub tail: [u8; 32],
}

/// The print of the regular file at `path` (links followed): of the one file opened, whatever is
/// renamed over its path meanwhile. `None` when there is none, or it is not a regular file.
///
/// # Errors
/// [`Error::Io`] when the machine refuses to open, describe or read it.
pub fn print(path: &Path) -> Result<Option<Print>, Error> {
    let mut file = match Native::open_to_read(path) {
        Ok(file) => file,
        Err(error) if absent(&error) => return Ok(None),
        Err(error) => return Err(Error::io("open", path)(error)),
    };
    let meta = file.metadata().map_err(Error::io("stat", path))?;
    if !meta.is_file() {
        return Ok(None);
    }
    let id = Native::open_file_id(&file).map_err(Error::io("stat", path))?;
    let size = meta.len();
    let start = size.saturating_sub(PRINT_SPAN);
    // A file cut while it is read hashes what was there: its print differs from the one before.
    let mut bytes = Vec::new();
    file.seek(SeekFrom::Start(start))
        .and_then(|_at| file.take(size - start).read_to_end(&mut bytes))
        .map_err(Error::io("read", path))?;
    Ok(Some(Print {
        id,
        size,
        tail: Sha256::digest(&bytes).into(),
    }))
}
