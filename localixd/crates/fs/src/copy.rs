//! `files/copy`'s work: an entry copied where nothing is, a folder with what it holds and a link
//! as a link (what it leads to is never followed). The whole entry is looked at first, never
//! followed, and refused before anything is written when it holds what a copy must not open (a
//! named pipe, a socket, a device: opening one to read could wait forever) or more than a copy
//! may carry (S6): deeper than [`COPY_DEPTH`], more than [`COPY_ENTRIES`] entries or
//! [`COPY_BYTES`] bytes. So a bound never leaves a copy half made, and a file is copied at most at
//! the length it had when looked at. Each entry is reached by its own real path under the copied one,
//! no link on it followed (`localixd_os::CheckedPaths`).

use std::fs::Metadata;
use std::io::{self, Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use localixd_os::{CheckedPaths as _, EntryKind, Native, PrivateFiles as _, RemoveOnDrop};

use crate::Error;

/// How many folders deep a copied folder may go.
pub const COPY_DEPTH: usize = 64;
/// How many entries one copy may hold, the copied one included.
pub const COPY_ENTRIES: usize = 10_000;
/// How many bytes the files of one copy may hold together.
pub const COPY_BYTES: u64 = 1 << 30;
/// What a copy past [`COPY_ENTRIES`] holds.
const MANY: &str = "more than 10 000 entries";
/// Chunk size for copying files while checking cancellation.
const CHUNK_BYTES: usize = 64 * 1024;

/// Returns an interrupted error if the caller's deadline has fired.
fn check_stop(stop: &AtomicBool, path: &Path) -> Result<(), Error> {
    if stop.load(Ordering::Acquire) {
        return Err(Error::Io {
            op: "copy",
            path: path.to_path_buf(),
            source: io::Error::new(io::ErrorKind::Interrupted, "copy cancelled"),
        });
    }
    Ok(())
}

/// What one entry of the copy is, as it was looked at.
enum Kind {
    Folder,
    Link,
    /// A file, with its length then.
    File(u64),
}

/// One entry to copy: where it is under the copied entry (empty for the entry itself) and what.
struct Planned {
    below: PathBuf,
    kind: Kind,
}

/// `base` with `below` under it: `base` itself for the copied entry (joining nothing would end it
/// in a separator, which names a file as a folder).
fn under(base: &Path, below: &Path) -> PathBuf {
    if below.as_os_str().is_empty() {
        base.to_path_buf()
    } else {
        base.join(below)
    }
}

/// A copy past one of its bounds: the machine's refusal, about `path`.
fn too_much(path: &Path, what: &str) -> Error {
    Error::Io {
        op: "copy",
        path: path.to_path_buf(),
        source: io::Error::other(format!("a copy may not hold {what}")),
    }
}

/// What the entry `source` (whose metadata is `found`) holds, the entry first and each folder
/// before what is in it, looked at without following a link.
fn plan(source: &Path, found: &Metadata, stop: &AtomicBool) -> Result<Vec<Planned>, Error> {
    let mut planned = Vec::new();
    let mut bytes = 0_u64;
    let mut next = vec![(PathBuf::new(), EntryKind::of(found), found.len(), 0_usize)];
    while let Some((below, kind, len, depth)) = next.pop() {
        let path = under(source, &below);
        check_stop(stop, &path)?;
        if planned.len() == COPY_ENTRIES {
            return Err(too_much(source, MANY));
        }
        let kind = match kind {
            EntryKind::Link => Kind::Link,
            EntryKind::Folder => {
                if depth == COPY_DEPTH {
                    return Err(too_much(&path, "folders more than 64 deep"));
                }
                let (inside, found) =
                    Native::list(&path, COPY_ENTRIES).map_err(Error::io("list", &path))?;
                if found > COPY_ENTRIES {
                    return Err(too_much(source, MANY));
                }
                next.extend(
                    (inside.into_iter())
                        .map(|each| (below.join(each.name), each.kind, each.len, depth + 1)),
                );
                Kind::Folder
            }
            EntryKind::File => {
                bytes = bytes.saturating_add(len);
                if bytes > COPY_BYTES {
                    return Err(too_much(source, "more than 1 GiB"));
                }
                Kind::File(len)
            }
            EntryKind::Other => return Err(Error::NotAFile { path }),
        };
        planned.push(Planned { below, kind });
    }
    Ok(planned)
}

/// Copies at most `limit` bytes from `from` to a new file at `to`, its owner's alone until it is whole
/// and then of the same access (`PrivateFiles::set_access_of`), removing
/// `to` on error or cancellation.
fn copy_file(from: &Path, to: &Path, limit: u64, stop: &AtomicBool) -> Result<u64, Error> {
    let made = |error: io::Error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            return Error::Exists {
                path: to.to_path_buf(),
            };
        }
        Error::Io {
            op: "copy",
            path: to.to_path_buf(),
            source: error,
        }
    };
    let Some((file, meta)) = Native::open_file(from).map_err(Error::io("open", from))? else {
        return Err(Error::NotAFile {
            path: from.to_path_buf(),
        });
    };
    let mut opened = file.take(limit);
    let written = Native::new_file(to, Native::PRIVATE).map_err(made)?;
    let unfinished = RemoveOnDrop::new(to, Native::remove_file);
    let mut written = written;
    let mut buf = vec![0_u8; CHUNK_BYTES];
    let mut total = 0_u64;
    loop {
        check_stop(stop, to)?;
        let read = opened.read(&mut buf).map_err(Error::io("read", from))?;
        let Some(piece) = buf.get(..read).filter(|piece| !piece.is_empty()) else {
            break;
        };
        written.write_all(piece).map_err(made)?;
        total = total.saturating_add(u64::try_from(read).unwrap_or(u64::MAX));
    }
    Native::set_access_of(&written, &meta).map_err(made)?;
    drop(written);
    unfinished.keep();
    Ok(total)
}

/// The entry `source` (whose metadata is `found`) copied to `target`, where nothing is.
///
/// # Errors
/// [`Error::NotAFile`] of an entry that is neither a file, a folder nor a link; [`Error::Exists`]
/// when something came to be where a copied entry goes; [`Error::Io`], a bound passed or the
/// machine's failure.
pub(crate) fn copy_whole(
    root: &Path,
    source: &Path,
    found: &Metadata,
    target: &Path,
    stop: &AtomicBool,
) -> Result<(), Error> {
    let mut copied = 0_u64;
    for each in plan(source, found, stop)? {
        check_stop(stop, source)?;
        let from = under(source, &each.below);
        let to = under(target, &each.below);
        let made = |error: io::Error| {
            if error.kind() == io::ErrorKind::AlreadyExists {
                return Error::Exists { path: to.clone() };
            }
            if error.kind() == io::ErrorKind::FileTooLarge {
                return too_much(source, "more than 1 GiB");
            }
            Error::Io {
                op: "copy",
                path: to.clone(),
                source: error,
            }
        };
        match each.kind {
            Kind::Folder => Native::new_folder(&to).map_err(made)?,
            Kind::Link => {
                let leads = Native::read_link(&from).map_err(Error::io("read link", &from))?;
                let remaining = COPY_BYTES.saturating_sub(copied);
                let wrote = Native::new_link(&leads, &to, root, remaining).map_err(made)?;
                copied = copied.saturating_add(wrote);
                if copied > COPY_BYTES {
                    return Err(too_much(source, "more than 1 GiB"));
                }
            }
            Kind::File(len) => {
                let remaining = COPY_BYTES.saturating_sub(copied);
                if len > remaining {
                    return Err(too_much(source, "more than 1 GiB"));
                }
                let wrote = copy_file(&from, &to, len, stop)?;
                copied = copied.saturating_add(wrote);
            }
        }
    }
    Ok(())
}
