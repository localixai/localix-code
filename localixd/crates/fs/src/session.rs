//! The files harnesses keep their sessions in, as the daemon compares them at use: one found by
//! the harness's id under its folder (`find.rs`), and a file's print (which file it is and the
//! hash of its last bytes; a new device and number under the same path means it was replaced).
//! Blocking calls: each runs under [`crate::bounded`].

use std::fs::{self, File};
use std::path::{Path, PathBuf};

use localixd_os::{FileId, Native, PrivateFiles as _};

use sha2::{Digest, Sha256};

use crate::Error;

mod find;

pub use find::{FIND_DEPTH, FIND_ENTRIES, find};

/// Which file a path is (the system's [`localixd_os::FileId`]), and how long it was when looked at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Identity {
    /// The device or volume it is on.
    pub dev: u64,
    /// Its number on that device (an inode on Unix).
    pub ino: u64,
    /// Its size in bytes.
    pub size: u64,
}

fn identity(id: FileId, meta: &fs::Metadata) -> Identity {
    Identity {
        dev: id.device,
        ino: id.index,
        size: meta.len(),
    }
}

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
    /// Which file, and its size when opened.
    pub identity: Identity,
    /// SHA-256 of its last `min(size, PRINT_SPAN)` bytes, as read from that one open file.
    pub tail: [u8; 32],
}

/// The print of the regular file at `path` (links followed); `None` when there is none.
///
/// # Errors
/// [`Error::Io`] when the machine refuses to open, describe or read it.
pub fn print(path: &Path) -> Result<Option<Print>, Error> {
    let Some(file) = Opened::open(path)? else {
        return Ok(None);
    };
    let size = file.identity.size;
    let start = size.saturating_sub(PRINT_SPAN);
    let mut bytes = vec![0_u8; usize::try_from(size - start).unwrap_or(0)];
    // A file cut while it is read hashes what was there: its print differs from the one before.
    let read = file.read_at(start, &mut bytes)?;
    bytes.truncate(read);
    Ok(Some(Print {
        identity: file.identity,
        tail: Sha256::digest(&bytes).into(),
    }))
}

/// A session file opened for reading, with what it was when opened: its print is of this one
/// file, whatever is renamed over its path meanwhile.
#[derive(Debug)]
struct Opened {
    file: File,
    path: PathBuf,
    identity: Identity,
}

impl Opened {
    /// The regular file at `path` (links followed); `None` when there is none, or it is not a
    /// regular file.
    ///
    /// # Errors
    /// [`Error::Io`] when the machine refuses to open or describe it.
    fn open(path: &Path) -> Result<Option<Self>, Error> {
        let file = match Native::open_to_read(path) {
            Ok(file) => file,
            Err(error) if absent(&error) => return Ok(None),
            Err(error) => return Err(Error::io("open", path)(error)),
        };
        let meta = file.metadata().map_err(Error::io("stat", path))?;
        if !meta.is_file() {
            return Ok(None);
        }
        let id = Native::open_file_id(&file).map_err(Error::io("stat", path))?;
        Ok(Some(Self {
            file,
            path: path.to_path_buf(),
            identity: identity(id, &meta),
        }))
    }

    /// Bytes from `offset` into `into`, as many as fit unless the file ends first: how many.
    ///
    /// # Errors
    /// [`Error::Io`] when the read fails.
    fn read_at(&self, offset: u64, into: &mut [u8]) -> Result<usize, Error> {
        let mut filled = 0_usize;
        while let Some(rest) = into.get_mut(filled..).filter(|rest| !rest.is_empty()) {
            let at = offset.saturating_add(u64::try_from(filled).unwrap_or(u64::MAX));
            match Native::read_at(&self.file, rest, at) {
                Ok(0) => break,
                Ok(read) => filled = filled.saturating_add(read),
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
                Err(error) => return Err(Error::io("read", &self.path)(error)),
            }
        }
        Ok(filled)
    }
}
