//! A root's files as `files/list`, `files/read` and the path guard read them: the I/O half of
//! each, a listing, a file's bytes, a path's links. A listing and a read take the real path that was
//! checked and follow no link on it (`localixd_os::CheckedPaths`). Blocking calls: each runs under
//! [`crate::bounded`]. What the answers mean (the order, text or binary, inside the root or not)
//! is `localixd-files`'s.

use std::fs::{self, Metadata};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use localixd_os::{CheckedPaths as _, EntryKind, Native, Places as _};
use std::time::{Duration, UNIX_EPOCH};

use localixd_contracts::ext::files::{FileEntry, FileKind};
use localixd_contracts::wire::{Count, NonNegative};
use sha2::{Digest, Sha256};

use crate::Error;

/// How much is read at a time while a file is hashed.
const CHUNK_BYTES: usize = 64 * 1024;

/// The real path of `path`, every link followed, or of its nearest ancestor that exists with
/// the rest appended: where a new file under it would really go. What is there but has no real
/// path the system will say is refused as missing, never taken for a new file.
///
/// # Errors
/// [`Error::Missing`] for something there whose real path the system does not say;
/// [`Error::NotAFolder`] when a file stands where a folder of the path should be;
/// [`Error::Io`] when the machine refuses (a permission, a loop of links).
pub fn real_or_nearest(path: &Path) -> Result<PathBuf, Error> {
    match Native::real(path) {
        Ok(real) => Ok(real),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            if fs::metadata(path).is_ok() {
                // Made since it was looked for, or named in a way that has no real path.
                return Native::real(path).map_err(Error::io("resolve", path));
            }
            let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
                return Ok(path.to_path_buf());
            };
            let real = real_or_nearest(parent)?;
            // A file in the way says so on Unix (`ENOTDIR`, above); Windows says the path is not
            // found, so the nearest that exists is asked whether it is a folder.
            if fs::metadata(&real).is_ok_and(|meta| !meta.is_dir()) {
                return Err(Error::NotAFolder {
                    path: path.to_path_buf(),
                });
            }
            Ok(real.join(name))
        }
        Err(error) => Err(Error::io("resolve", path)(error)),
    }
}

/// Milliseconds since the epoch with their fraction, as Node's `mtimeMs` (0 for a moment
/// before the epoch or one the machine cannot say). `None` cannot happen: a duration is never
/// negative; it is kept as an `Option` so no `unwrap` stands in for that reasoning.
fn modified_ms(meta: &Metadata) -> Option<NonNegative> {
    let since = (meta.modified().ok()).and_then(|at| at.duration_since(UNIX_EPOCH).ok());
    millis(since.unwrap_or(Duration::ZERO))
}

/// `since` the epoch in milliseconds with their fraction.
fn millis(since: Duration) -> Option<NonNegative> {
    NonNegative::try_from(since.as_secs_f64() * 1000.0).ok()
}

const fn kind_of(kind: EntryKind) -> FileKind {
    match kind {
        EntryKind::Folder => FileKind::Dir,
        EntryKind::File => FileKind::File,
        EntryKind::Link => FileKind::Link,
        EntryKind::Other => FileKind::Other,
    }
}

/// The entries of the folder at `folder`, as many as `most` in the order the machine lists them,
/// each as it is itself (a link is listed as a link, never opened as a folder here, S2; what it
/// leads to is its `target`); an entry gone before it was looked at is left out. Also how many
/// names the folder held, so the caller says whether the list was cut.
///
/// # Errors
/// [`Error::Missing`], [`Error::NotAFolder`], or [`Error::Io`] for the folder itself.
pub fn list(folder: &Path, most: usize) -> Result<(Vec<FileEntry>, usize), Error> {
    let (listed, found) = Native::list(folder, most).map_err(Error::io("list", folder))?;
    let entries = (listed.into_iter())
        .filter_map(|entry| {
            let kind = kind_of(entry.kind);
            let size = matches!(kind, FileKind::File)
                .then(|| Count::new(entry.len).ok())
                .flatten();
            // A link is listed as a link; what it leads to is said beside it, by one `stat` that
            // follows it to its end (none when it leads nowhere).
            let target = matches!(kind, FileKind::Link)
                .then(|| fs::metadata(folder.join(&entry.name)).ok())
                .flatten()
                .map(|led| kind_of(EntryKind::of(&led)).into());
            Some(FileEntry {
                name: entry.name.to_string_lossy().into_owned(),
                kind: kind.into(),
                size,
                modified: millis(entry.modified)?,
                target,
            })
        })
        .collect();
    Ok((entries, found))
}

/// One folder's entries as a walk takes them: each name, and whether it is a folder (a link is
/// not one: a walk never follows it). An unreadable folder has none.
#[must_use]
pub fn walk_entries(folder: &Path) -> Vec<(String, bool)> {
    let Ok(names) = fs::read_dir(folder) else {
        return Vec::new();
    };
    names
        .filter_map(Result::ok)
        .map(|entry| {
            let folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
            (entry.file_name().to_string_lossy().into_owned(), folder)
        })
        .collect()
}

/// A file as `files/read` reads it.
#[derive(Debug, Clone, PartialEq)]
pub struct Content {
    /// Its size, by `lstat`.
    pub size: u64,
    /// Last modified, milliseconds since the epoch with their fraction.
    pub modified: NonNegative,
    /// SHA-256 of all of it, hex.
    pub hash: String,
    /// All of it when it was no larger than `whole`; else its first `head` bytes.
    pub bytes: Vec<u8>,
}

/// The file at `path`, a real path (a link is not a file), read whole when no larger than
/// `whole` bytes, else hashed as a stream with only its first `head` bytes kept.
///
/// # Errors
/// [`Error::Missing`], [`Error::NotAFile`], or [`Error::Io`].
pub fn read(path: &Path, whole: u64, head: usize) -> Result<Content, Error> {
    read_until(path, whole, head, &AtomicBool::new(false))
}

/// Like [`read`], stopping early with an interrupted error when `stop` becomes true (S6).
///
/// # Errors
/// [`Error::Missing`], [`Error::NotAFile`], or [`Error::Io`].
pub fn read_until(
    path: &Path,
    whole: u64,
    head: usize,
    stop: &AtomicBool,
) -> Result<Content, Error> {
    let Some((mut file, meta)) = Native::open_file(path).map_err(Error::io("open", path))? else {
        return Err(Error::NotAFile {
            path: path.to_path_buf(),
        });
    };
    let mut hasher = Sha256::new();
    let small = meta.len() <= whole;
    let max_whole = usize::try_from(whole).unwrap_or(usize::MAX);
    let keep = if small {
        usize::try_from(meta.len())
            .unwrap_or(max_whole)
            .min(max_whole)
    } else {
        head
    };
    let mut bytes = Vec::with_capacity(keep);
    let mut chunk = vec![0_u8; CHUNK_BYTES];
    let mut size = 0_u64;
    loop {
        if stop.load(Ordering::Acquire) {
            return Err(Error::Io {
                op: "read",
                path: path.to_path_buf(),
                source: std::io::Error::new(std::io::ErrorKind::Interrupted, "read cancelled"),
            });
        }
        let read = file.read(&mut chunk).map_err(Error::io("read", path))?;
        let Some(piece) = chunk.get(..read).filter(|piece| !piece.is_empty()) else {
            break;
        };
        hasher.update(piece);
        size = size.saturating_add(u64::try_from(read).unwrap_or(u64::MAX));
        let room = if small {
            max_whole.saturating_sub(bytes.len())
        } else {
            head.saturating_sub(bytes.len())
        };
        bytes.extend_from_slice(piece.get(..read.min(room)).unwrap_or_default());
    }
    let modified = modified_ms(&meta).ok_or_else(|| Error::Io {
        op: "stat",
        path: path.to_path_buf(),
        source: std::io::Error::other("a modified time the wire cannot hold"),
    })?;
    Ok(Content {
        size: if small { size } else { meta.len() },
        modified,
        hash: crate::hex(&hasher.finalize()),
        bytes,
    })
}

/// A slice of a file as `files/read` reads it with `offset`: the file's size and time, and the
/// bytes of the slice alone.
#[derive(Debug, Clone, PartialEq)]
pub struct Slice {
    /// The whole file's size, by `lstat`.
    pub size: u64,
    /// Last modified, milliseconds since the epoch with their fraction.
    pub modified: NonNegative,
    /// At most `length` bytes from `offset`; fewer near the end, none past it.
    pub bytes: Vec<u8>,
}

/// At most `length` bytes of the file at `path`, a real path (a link is not a file), from
/// `offset`, in one bounded read: the rest of the file is never read.
///
/// # Errors
/// [`Error::NotAFile`], [`Error::Missing`], or the system's failure to open or read it.
pub fn read_slice(path: &Path, offset: u64, length: u64) -> Result<Slice, Error> {
    let mut file = OpenFile::at(path, offset)?;
    let (size, modified) = (file.size, file.modified);
    let bytes = file.next(length.min(size.saturating_sub(offset)))?;
    Ok(Slice {
        size,
        modified,
        bytes,
    })
}

/// A file open to be read as it goes, from one place on.
#[derive(Debug)]
pub struct OpenFile {
    size: u64,
    modified: NonNegative,
    file: fs::File,
    path: PathBuf,
}

impl OpenFile {
    /// The file at `path`, a real path (a link is not a file), open at byte `offset`.
    ///
    /// # Errors
    /// [`Error::NotAFile`], [`Error::Missing`], or the system's failure to open it.
    pub fn at(path: &Path, offset: u64) -> Result<Self, Error> {
        let Some((mut file, meta)) = Native::open_file(path).map_err(Error::io("open", path))?
        else {
            return Err(Error::NotAFile {
                path: path.to_path_buf(),
            });
        };
        let modified = modified_ms(&meta).ok_or_else(|| Error::Io {
            op: "stat",
            path: path.to_path_buf(),
            source: std::io::Error::other("a modified time the wire cannot hold"),
        })?;
        let size = meta.len();
        if offset > 0 {
            file.seek(SeekFrom::Start(offset))
                .map_err(Error::io("seek", path))?;
        }
        Ok(Self {
            size,
            modified,
            file,
            path: path.to_path_buf(),
        })
    }

    /// The whole file's size as it was opened, by `lstat`.
    #[must_use]
    pub const fn size(&self) -> u64 {
        self.size
    }

    /// Last modified as it was opened, milliseconds since the epoch with their fraction.
    #[must_use]
    pub const fn modified(&self) -> NonNegative {
        self.modified
    }

    /// The next `most` bytes; fewer only where the file ends.
    ///
    /// # Errors
    /// The system's failure to read it.
    pub fn next(&mut self, most: u64) -> Result<Vec<u8>, Error> {
        let mut bytes = Vec::with_capacity(usize::try_from(most).unwrap_or(0));
        (&mut self.file)
            .take(most)
            .read_to_end(&mut bytes)
            .map_err(Error::io("read", &self.path))?;
        Ok(bytes)
    }
}
