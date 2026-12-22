//! [`CheckedPaths`] on Unix: the folder a path is in is opened with no link followed on the way
//! (`O_NOFOLLOW_ANY` on macOS, elsewhere folder by folder) and the entry reached by its name in that
//! open folder, whatever its path leads to by then.

use std::ffi::{CStr, CString, OsStr, OsString};
use std::fs::{self, File, Metadata};
use std::io;
use std::os::unix::ffi::{OsStrExt as _, OsStringExt as _};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rustix::fd::{AsFd, OwnedFd};
use rustix::fs::{
    AtFlags, Dir, FileType, Mode, OFlags, mkdirat, openat, readlinkat, renameat, statat, symlinkat,
    unlinkat,
};
use rustix::io::Errno;

use super::Unix;
use crate::checked::{CheckedPaths, Entry, EntryKind};

/// How a folder is opened only to reach what is in it, which asks for no right to list it.
#[cfg(any(target_os = "linux", target_os = "android"))]
const PASS: OFlags = OFlags::PATH;
/// The same on macOS: `O_SEARCH`, which `rustix` does not name.
#[cfg(target_vendor = "apple")]
const PASS: OFlags = OFlags::from_bits_retain(0x4000_0000);
/// The same where the system has no such mode.
#[cfg(not(any(target_os = "linux", target_os = "android", target_vendor = "apple")))]
const PASS: OFlags = OFlags::RDONLY;

/// Opens what is at `path` with no link followed, at its end either.
#[cfg(target_vendor = "apple")]
fn open(path: &Path, flags: OFlags) -> Result<OwnedFd, Errno> {
    let flags = flags | OFlags::NOFOLLOW_ANY | OFlags::CLOEXEC;
    rustix::fs::open(path, flags, Mode::empty())
}

/// Opens what is at `path` with no link followed, at its end either. Linux has one call for it,
/// `openat2`, which is not used: a system that filters calls, as Android does for an app, may end
/// the program that makes one it does not know, where these steps are calls every one allows.
#[cfg(not(target_vendor = "apple"))]
fn open(path: &Path, flags: OFlags) -> Result<OwnedFd, Errno> {
    walk(path, flags)
}

/// [`open`] in steps every Unix has: each folder of the absolute `path` opened in the one before.
#[cfg(any(test, not(target_vendor = "apple")))]
fn walk(path: &Path, flags: OFlags) -> Result<OwnedFd, Errno> {
    use std::path::Component;
    let step = OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let pass = step | PASS | OFlags::DIRECTORY;
    let mut parts = path.components().peekable();
    if parts.next() != Some(Component::RootDir) {
        return Err(Errno::INVAL);
    }
    let first = if parts.peek().is_some() {
        pass
    } else {
        step | flags
    };
    let mut at = rustix::fs::open("/", first, Mode::empty())?;
    while let Some(part) = parts.next() {
        let Component::Normal(name) = part else {
            return Err(Errno::INVAL);
        };
        let how = if parts.peek().is_some() {
            pass
        } else {
            step | flags
        };
        at = openat(&at, name, how, Mode::empty())?;
    }
    Ok(at)
}

/// The folder `path` is in, open, and its name there.
fn held(path: &Path) -> Result<(OwnedFd, &OsStr), Errno> {
    let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(Errno::INVAL);
    };
    Ok((open(folder, PASS | OFlags::DIRECTORY)?, name))
}

/// The names in `folder`, each with what the listing says it is (`Unknown` on some disks).
fn names(folder: impl AsFd) -> Result<Vec<(CString, FileType)>, Errno> {
    let mut names = Vec::new();
    for entry in Dir::read_from(folder)? {
        let entry = entry?;
        if !matches!(entry.file_name().to_bytes(), b"." | b"..") {
            names.push((entry.file_name().to_owned(), entry.file_type()));
        }
    }
    Ok(names)
}

fn kind_of(kind: FileType) -> EntryKind {
    match kind {
        FileType::Directory => EntryKind::Folder,
        FileType::RegularFile => EntryKind::File,
        FileType::Symlink => EntryKind::Link,
        FileType::Fifo
        | FileType::Socket
        | FileType::CharacterDevice
        | FileType::BlockDevice
        | FileType::Unknown => EntryKind::Other,
    }
}

/// The entry `name` of `folder`, a link not followed.
fn look(folder: impl AsFd, name: &CStr) -> Result<Entry, Errno> {
    let stat = statat(folder, name, AtFlags::SYMLINK_NOFOLLOW)?;
    let modified = u64::try_from(stat.st_mtime).map_or(Duration::ZERO, |seconds| {
        Duration::new(seconds, u32::try_from(stat.st_mtime_nsec).unwrap_or(0))
    });
    Ok(Entry {
        name: OsStr::from_bytes(name.to_bytes()).to_owned(),
        kind: kind_of(FileType::from_raw_mode(stat.st_mode)),
        len: u64::try_from(stat.st_size).unwrap_or(0),
        modified,
    })
}

/// Removes the folder `name` of `folder` and what it holds, each reached through the folder it is
/// in; an entry someone else removed first is gone as asked.
fn empty(folder: impl AsFd, name: &CStr) -> Result<(), Errno> {
    let gone = |removed: Result<(), Errno>| match removed {
        Err(Errno::NOENT) => Ok(()),
        removed => removed,
    };
    let how = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let inside = openat(folder.as_fd(), name, how, Mode::empty())?;
    for (each, kind) in names(&inside)? {
        let kind = if kind == FileType::Unknown {
            match look(&inside, &each) {
                Ok(found) => found.kind,
                Err(Errno::NOENT) => continue,
                Err(error) => return Err(error),
            }
        } else {
            kind_of(kind)
        };
        gone(if kind == EntryKind::Folder {
            empty(&inside, &each)
        } else {
            unlinkat(&inside, &each, AtFlags::empty())
        })?;
    }
    unlinkat(folder, name, AtFlags::REMOVEDIR)
}

impl CheckedPaths for Unix {
    fn open_file(path: &Path) -> io::Result<Option<(File, Metadata)>> {
        let fd = match open(path, OFlags::RDONLY | OFlags::NONBLOCK) {
            Ok(fd) => fd,
            Err(Errno::ISDIR) => return Ok(None),
            Err(Errno::LOOP | Errno::MLINK) => {
                if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
                    return Ok(None);
                }
                return Err(io::Error::from(Errno::LOOP));
            }
            Err(error @ (Errno::NXIO | Errno::OPNOTSUPP)) => {
                if fs::symlink_metadata(path).is_ok_and(|meta| !meta.is_file()) {
                    return Ok(None);
                }
                return Err(io::Error::from(error));
            }
            Err(error) => return Err(io::Error::from(error)),
        };
        let file = File::from(fd);
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Ok(None);
        }
        Ok(Some((file, meta)))
    }

    fn list(path: &Path, most: usize) -> io::Result<(Vec<Entry>, usize)> {
        let folder = open(path, OFlags::RDONLY | OFlags::DIRECTORY)?;
        let mut entries = Vec::with_capacity(most.min(1024));
        let mut found = 0_usize;
        for entry in Dir::read_from(&folder)? {
            let Ok(entry) = entry else { continue };
            if matches!(entry.file_name().to_bytes(), b"." | b"..") {
                continue;
            }
            found = found.saturating_add(1);
            if entries.len() < most
                && let Ok(entry) = look(&folder, entry.file_name())
            {
                entries.push(entry);
            }
        }
        Ok((entries, found))
    }

    fn new_file(path: &Path, access: u32) -> io::Result<File> {
        let (folder, name) = held(path)?;
        let how = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC;
        let mode = Mode::from_bits_truncate(rustix::fs::RawMode::try_from(access).unwrap_or(0));
        Ok(File::from(openat(&folder, name, how, mode)?))
    }

    fn new_folder(path: &Path) -> io::Result<()> {
        let (folder, name) = held(path)?;
        Ok(mkdirat(&folder, name, Mode::from_bits_truncate(0o777))?)
    }

    fn read_link(path: &Path) -> io::Result<PathBuf> {
        let (folder, name) = held(path)?;
        let leads = readlinkat(&folder, name, Vec::new())?;
        Ok(PathBuf::from(OsString::from_vec(leads.into_bytes())))
    }

    fn new_link(target: &Path, at: &Path, _root: &Path, _limit: u64) -> io::Result<u64> {
        let (folder, name) = held(at)?;
        symlinkat(target, &folder, name)?;
        Ok(0)
    }

    fn move_over(from: &Path, to: &Path) -> io::Result<()> {
        let ((from, moved), (to, name)) = (held(from)?, held(to)?);
        Ok(renameat(&from, moved, &to, name)?)
    }

    fn move_new(from: &Path, to: &Path) -> io::Result<()> {
        let ((from, moved), (to, name)) = (held(from)?, held(to)?);
        super::moves::move_new((from.as_fd(), moved), (to.as_fd(), name))
    }

    fn remove_file(path: &Path) -> io::Result<()> {
        let (folder, name) = held(path)?;
        Ok(unlinkat(&folder, name, AtFlags::empty())?)
    }

    fn remove_folder(path: &Path) -> io::Result<()> {
        let (folder, name) = held(path)?;
        Ok(unlinkat(&folder, name, AtFlags::REMOVEDIR)?)
    }

    fn remove_all(path: &Path) -> io::Result<()> {
        let (folder, name) = held(path)?;
        Ok(empty(&folder, &CString::new(name.as_bytes())?)?)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

    use super::*;
    use crate::places::Places as _;

    /// The steps every Unix has reach what the one call does, and stop at a link as it does.
    #[test]
    fn a_path_walked_folder_by_folder_is_opened_as_in_one_step() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = Unix::real(dir.path()).unwrap();
        fs::create_dir_all(root.join("a/inner")).unwrap();
        fs::write(root.join("a/inner/f"), "f").unwrap();
        std::os::unix::fs::symlink("a", root.join("to-a")).unwrap();
        std::os::unix::fs::symlink("f", root.join("a/inner/to-f")).unwrap();
        for (path, opens) in [
            ("a/inner/f", true),
            ("a/inner", true),
            ("a/gone", false),
            ("to-a/inner/f", false),
            ("a/inner/to-f", false),
        ] {
            let path = root.join(path);
            let walked = walk(&path, OFlags::RDONLY);
            assert_eq!(walked.is_ok(), opens, "{}: {walked:?}", path.display());
            assert_eq!(open(&path, OFlags::RDONLY).is_ok(), opens);
        }
        assert!(walk(Path::new("/"), OFlags::RDONLY).is_ok());
        assert_eq!(
            walk(Path::new("a"), OFlags::RDONLY).unwrap_err(),
            Errno::INVAL
        );
    }
}
