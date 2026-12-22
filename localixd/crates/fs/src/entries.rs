//! A root's entries changed (`files/mkdir`, `/rename`, `/copy`, `/delete`).
//! Every path is absolute, real and already kept inside its root by the caller (`localixd-files`'s
//! `resolve_inside` on the entry's folder, S2), and is used as it was checked: no link on it is
//! followed (`localixd_os::CheckedPaths`), so a folder of it replaced by a link meanwhile fails the
//! call. The entry itself is never followed either, so a link is moved or deleted as a link and
//! what it points to is never touched. Each refusal names the path it is about: the entry, or the
//! folder it is in. The trash alone is the system's own, which takes a path as it finds it.
//!
//! Blocking calls: each runs under [`crate::bounded`].

use std::collections::BTreeMap;
use std::fs::{self, Metadata};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use localixd_os::{CheckedPaths as _, Native, PrivateFiles as _, Trash as _};

use crate::Error;

/// The folder `path` is in (itself for the file system's root).
fn parent(path: &Path) -> PathBuf {
    path.parent().unwrap_or(path).to_path_buf()
}

/// `path`'s `lstat`, never followed: what a move checks before it resolves where the entry goes,
/// so a missing entry is refused before anything about its target.
///
/// # Errors
/// [`Error::Missing`] of `path` when nothing is there; [`Error::NotAFolder`] of the folder it is
/// in when a file stands where a folder above should be; [`Error::Io`].
pub fn entry(path: &Path) -> Result<Metadata, Error> {
    fs::symlink_metadata(path).map_err(|source| {
        if source.kind() == std::io::ErrorKind::NotADirectory {
            Error::NotAFolder { path: parent(path) }
        } else {
            Error::io("stat", path)(source)
        }
    })
}

/// Makes the folder `path` and the folders above it.
///
/// # Errors
/// [`Error::Exists`] when anything is at `path` already (a link too); [`Error::NotAFolder`] of
/// the folder it is in when a file stands on the way; [`Error::Io`].
pub fn make_folder(path: &Path) -> Result<(), Error> {
    if fs::symlink_metadata(path).is_ok() {
        return Err(Error::Exists {
            path: path.to_path_buf(),
        });
    }
    make_folders(path).map_err(|source| {
        if source.kind() == std::io::ErrorKind::NotADirectory || file_in_the_way(path) {
            Error::NotAFolder { path: parent(path) }
        } else {
            Error::Io {
                op: "make",
                path: path.to_path_buf(),
                source,
            }
        }
    })
}

/// Makes the folder `path` and those above it that are missing; one already there is as good.
pub(crate) fn make_folders(path: &Path) -> std::io::Result<()> {
    if is_folder(path) {
        return Ok(());
    }
    let made = match (Native::new_folder(path), path.parent()) {
        (Err(error), Some(above)) if error.kind() == std::io::ErrorKind::NotFound => {
            make_folders(above)?;
            Native::new_folder(path)
        }
        (made, _) => made,
    };
    // Made by someone else since it was looked for.
    made.or_else(|error| if is_folder(path) { Ok(()) } else { Err(error) })
}

/// Whether a folder is at `path` itself, not through a link there.
fn is_folder(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

/// Whether the nearest folder above `path` that is there is not a folder: what Unix says as
/// `ENOTDIR` and Windows as a path not found, or as the file being there already.
fn file_in_the_way(path: &Path) -> bool {
    path.ancestors()
        .skip(1)
        .find_map(|above| fs::metadata(above).ok())
        .is_some_and(|meta| !meta.is_dir())
}

/// Moves the entry at `source` to `target`, where nothing is yet; its new folder must exist and
/// be a folder. On a file system that ignores case, `a` moved to `A` finds itself there: no clash.
///
/// # Errors
/// [`Error::Missing`] of `source`, or of `target`'s folder; [`Error::IntoItself`] when `target`
/// is under `source`; [`Error::Exists`] of `target`; [`Error::NotAFolder`] of `target`'s folder
/// when it is not one; [`Error::Io`].
pub fn move_entry(source: &Path, target: &Path) -> Result<(), Error> {
    // The source is there (its absence is refused by name).
    entry(source)?;
    // A folder moved into itself would leave the tree it names.
    if target != source && target.starts_with(source) {
        return Err(Error::IntoItself {
            path: target.to_path_buf(),
        });
    }
    let exists = || Error::Exists {
        path: target.to_path_buf(),
    };
    // The same entry under another case of its name, on a disk that does not tell them apart:
    // the one move onto a name that is there.
    let itself = Native::entry_id(target)
        .is_ok_and(|there| Native::entry_id(source).is_ok_and(|moving| moving == there));
    let folder = parent(target);
    if !entry(&folder)?.is_dir() {
        return Err(Error::NotAFolder { path: folder });
    }
    let moved = if itself {
        Native::move_over(source, target)
    } else {
        // One step that refuses a name taken, even by an entry made since it was looked for.
        Native::move_new(source, target)
    };
    moved.map_err(|source_error| {
        if source_error.kind() == std::io::ErrorKind::AlreadyExists {
            return exists();
        }
        Error::Io {
            op: "move",
            path: source.to_path_buf(),
            source: source_error,
        }
    })
}

/// Copies the entry at `source` to `target`, where nothing is yet: a file with its bytes and
/// access, a folder with what it holds, a link as a link (`CheckedPaths::new_link`: on
/// Windows, a copy of the file it leads to). The whole entry is looked at first and refused
/// before anything is written when it holds what a copy must not open or passes the copy's
/// bounds (`crate::copy`); each new entry is made only where nothing is, so a name taken
/// meanwhile stops the copy there and what was copied before it stays.
///
/// # Errors
/// [`Error::Missing`] of `source`, or of `target`'s folder; [`Error::IntoItself`] when `target`
/// is under `source`; [`Error::Exists`] of `target`; [`Error::NotAFolder`] of `target`'s folder
/// when it is not one; [`Error::NotAFile`] of a named pipe, socket or device in it;
/// [`Error::Io`], a bound passed or the machine's failure.
pub fn copy_entry(root: &Path, source: &Path, target: &Path) -> Result<(), Error> {
    copy_entry_until(root, source, target, &AtomicBool::new(false))
}

/// Copies the entry at `source` to `target` within `root`, stopping early when `stop` becomes
/// true (S6).
///
/// # Errors
/// Same as [`copy_entry`], plus an interrupted [`Error::Io`] if cancelled.
pub fn copy_entry_until(
    root: &Path,
    source: &Path,
    target: &Path,
    stop: &AtomicBool,
) -> Result<(), Error> {
    let found = entry(source)?;
    if target != source && target.starts_with(source) {
        return Err(Error::IntoItself {
            path: target.to_path_buf(),
        });
    }
    if fs::symlink_metadata(target).is_ok() {
        return Err(Error::Exists {
            path: target.to_path_buf(),
        });
    }
    let folder = parent(target);
    if !entry(&folder)?.is_dir() {
        return Err(Error::NotAFolder { path: folder });
    }
    crate::copy::copy_whole(root, source, &found, target, stop)
}

/// The entry at `path` (a file, a link as the link, a folder with what it holds) moved to the
/// trash of the person whose home `env` names, where they can put it back.
///
/// # Errors
/// [`Error::Missing`]; [`Error::NotAFolder`] of the folder it is in; [`Error::Io`], the system's
/// refusal (no trash on that volume, one it cannot reach).
pub fn trash_entry(path: &Path, env: &BTreeMap<String, String>) -> Result<(), Error> {
    entry(path)?;
    Native::trash(path, env).map_err(|source| Error::Io {
        op: "trash",
        path: path.to_path_buf(),
        source,
    })
}

/// Deletes the entry at `path` for good: a file or a link (never what it points to) unlinked, a
/// folder removed when empty, or with all it holds when `recursive` (links inside it removed as
/// links, never followed).
///
/// # Errors
/// [`Error::Missing`]; [`Error::NotEmpty`] for a folder with something in it and no
/// `recursive`; [`Error::NotAFolder`] of the folder it is in; [`Error::Io`].
pub fn remove_entry(path: &Path, recursive: bool) -> Result<(), Error> {
    let found = entry(path)?;
    let failed = |source| Error::Io {
        op: "delete",
        path: path.to_path_buf(),
        source,
    };
    if !found.is_dir() {
        return Native::remove_file(path).map_err(failed);
    }
    if recursive {
        return Native::remove_all(path).map_err(failed);
    }
    let (_, inside) = Native::list(path, 0).map_err(Error::io("list", path))?;
    if inside > 0 {
        return Err(Error::NotEmpty {
            path: path.to_path_buf(),
        });
    }
    Native::remove_folder(path).map_err(failed)
}
