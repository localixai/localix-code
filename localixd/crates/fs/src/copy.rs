//! `files/copy`'s work: an entry copied where nothing is, a folder with what it holds and a link
//! as a link (what it leads to is never followed). The whole entry is looked at first, never
//! followed, and refused before anything is written when it holds what a copy must not open (a
//! named pipe, a socket, a device: opening one to read could wait forever) or more than a copy
//! may carry (S6): deeper than [`COPY_DEPTH`], more than [`COPY_ENTRIES`] entries or
//! [`COPY_BYTES`] bytes. So a bound never leaves a copy half made, and a file is copied at most at
//! the length it had when looked at.

use std::fs::{self, Metadata};
use std::io::{self, Read as _};
use std::path::{Path, PathBuf};

use localixd_os::{Native, PrivateFiles as _};

use crate::Error;

/// How many folders deep a copied folder may go.
pub const COPY_DEPTH: usize = 64;
/// How many entries one copy may hold, the copied one included.
pub const COPY_ENTRIES: usize = 10_000;
/// How many bytes the files of one copy may hold together.
pub const COPY_BYTES: u64 = 1 << 30;

/// What one entry of the copy is, as it was looked at.
enum Kind {
    Folder,
    Link,
    /// A file, with its metadata (its access) and its length then.
    File(Metadata),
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
fn plan(source: &Path, found: Metadata) -> Result<Vec<Planned>, Error> {
    let mut planned = Vec::new();
    let mut bytes = 0_u64;
    let mut next = vec![(PathBuf::new(), found, 0_usize)];
    while let Some((below, meta, depth)) = next.pop() {
        let path = under(source, &below);
        if planned.len() == COPY_ENTRIES {
            return Err(too_much(source, "more than 10 000 entries"));
        }
        let kind = if meta.is_symlink() {
            Kind::Link
        } else if meta.is_dir() {
            if depth == COPY_DEPTH {
                return Err(too_much(&path, "folders more than 64 deep"));
            }
            for each in fs::read_dir(&path).map_err(Error::io("list", &path))? {
                let each = each.map_err(Error::io("list", &path))?;
                let inside = each.path();
                let meta = fs::symlink_metadata(&inside).map_err(Error::io("stat", &inside))?;
                next.push((below.join(each.file_name()), meta, depth + 1));
            }
            Kind::Folder
        } else if meta.is_file() {
            bytes = bytes.saturating_add(meta.len());
            if bytes > COPY_BYTES {
                return Err(too_much(source, "more than 1 GiB"));
            }
            Kind::File(meta)
        } else {
            return Err(Error::NotAFile { path });
        };
        planned.push(Planned { below, kind });
    }
    Ok(planned)
}

/// The entry `source` (whose metadata is `found`) copied to `target`, where nothing is.
///
/// # Errors
/// [`Error::NotAFile`] of an entry that is neither a file, a folder nor a link; [`Error::Exists`]
/// when something came to be where a copied entry goes; [`Error::Io`], a bound passed or the
/// machine's failure.
pub(crate) fn copy_whole(source: &Path, found: Metadata, target: &Path) -> Result<(), Error> {
    for each in plan(source, found)? {
        let from = under(source, &each.below);
        let to = under(target, &each.below);
        let made = |error: io::Error| {
            if error.kind() == io::ErrorKind::AlreadyExists {
                return Error::Exists { path: to.clone() };
            }
            Error::Io {
                op: "copy",
                path: to.clone(),
                source: error,
            }
        };
        match each.kind {
            Kind::Folder => fs::create_dir(&to).map_err(made)?,
            Kind::Link => {
                let leads = fs::read_link(&from).map_err(Error::io("read link", &from))?;
                Native::link_inside(&leads, &to).map(drop).map_err(made)?;
            }
            Kind::File(meta) => {
                let opened = Native::open_to_read(&from).map_err(Error::io("open", &from))?;
                let mut options = fs::OpenOptions::new();
                options.write(true).create_new(true);
                let mut written =
                    Native::open_with(&mut options, &to, Native::access(&meta)).map_err(made)?;
                io::copy(&mut opened.take(meta.len()), &mut written).map_err(made)?;
            }
        }
    }
    Ok(())
}
