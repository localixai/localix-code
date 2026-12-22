//! A file written whole and atomically (`files/write`):
//! checked against the version it replaces, then written beside it under a temporary name
//! (`.<name>.<12 hex>.tmp`) and renamed over it, so a reader or a watch never sees half of it.
//! Who may use the file it replaces is kept (`localixd_os::PrivateFiles::Access`, R6: its mode on
//! Unix, with its group, and 0644 for a new one), set on the open file so the umask does not change it,
//! once it is whole: until then the temporary is its owner's alone. The temporary is removed on any failure; the folders above are made.
//!
//! Blocking: run it under [`crate::bounded`]. That a check and its rename never interleave with
//! another write of the same file is the core's (one write of a file at a time).

use std::fs::{self, File, Metadata};
use std::hash::{BuildHasher, RandomState};
use std::io::Write as _;
use std::path::{Path, PathBuf};

use localixd_os::{CheckedPaths as _, Native, PrivateFiles, RemoveOnDrop};
use sha2::{Digest, Sha256};

use crate::Error;
use crate::entries::make_folders;
use crate::tree;

/// How many temporary names are tried before the write gives up (each is 48 random bits, so a
/// second is already a collision with a file someone made by that name).
const TRIES: u32 = 4;

/// What a write left: the new version.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written {
    /// SHA-256 of the bytes written, hex.
    pub hash: String,
    /// How many bytes.
    pub size: u64,
}

/// Writes `bytes` to `path`, a real path no link on which is followed, whole, atomically, if the file there is the version `base` names
/// (its SHA-256, hex; `None`: no file may be there).
///
/// # Errors
/// [`Error::Conflict`] when it is not that version; [`Error::NotAFile`] when something other than
/// a file is there; [`Error::NotAFolder`] when a file stands where a folder above should be;
/// [`Error::Io`] when the machine refuses (the temporary is gone then).
pub fn replace(path: &Path, bytes: &[u8], base: Option<&str>) -> Result<Written, Error> {
    let now = match tree::read(path, 0, 0) {
        Ok(content) => Some(content.hash),
        Err(Error::Missing { .. }) => None,
        Err(error) => return Err(error),
    };
    if now.as_deref() != base {
        return Err(Error::Conflict {
            path: path.to_path_buf(),
        });
    }
    let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(Error::NotAFile {
            path: path.to_path_buf(),
        });
    };
    make_folders(folder).map_err(Error::io("make", folder))?;
    // `stat`, links followed: the access kept is that of the file a link points to.
    let like = fs::metadata(path).ok();
    let name = name.to_string_lossy();
    beside(folder, &name, bytes, like.as_ref(), |temporary| {
        Native::move_over(temporary, path)
    })
    .map_err(Error::io("write", path))?;
    Ok(Written {
        hash: crate::hex(&Sha256::digest(bytes)),
        size: u64::try_from(bytes.len()).unwrap_or(u64::MAX),
    })
}

/// A fresh temporary name beside `name` in `folder`.
fn temporary_name(folder: &Path, name: &str) -> PathBuf {
    // 48 bits from the standard library's per-process random keys: no dependency for a name
    // that `create_new` makes sure is unused anyway.
    let random = RandomState::new().hash_one(name) & 0xffff_ffff_ffff;
    let mut hex = crate::hex(&random.to_be_bytes());
    hex.drain(..4);
    folder.join(format!(".{name}.{hex}.tmp"))
}

/// `bytes` written to a new temporary beside `name` in `folder` with the access of the file `like`
/// describes, an ordinary one's when there is none, then `place`d (the
/// rename over the file); the temporary is removed when anything fails.
fn beside(
    folder: &Path,
    name: &str,
    bytes: &[u8],
    like: Option<&Metadata>,
    place: impl FnOnce(&Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let (mut file, temporary) = create(folder, name)?;
    file.write_all(bytes)?;
    match like {
        Some(like) => Native::set_access_of(&file, like)?,
        None => Native::set_access(&file, Native::ORDINARY)?,
    }
    drop(file);
    place(temporary.path())?;
    temporary.keep();
    Ok(())
}

/// A new temporary file, open for writing, its guard beside it.
fn create(folder: &Path, name: &str) -> std::io::Result<(File, RemoveOnDrop)> {
    let mut last = None;
    for _ in 0..TRIES {
        let path = temporary_name(folder, name);
        match Native::new_file(&path, Native::PRIVATE) {
            // One that cannot be removed stays a hidden `.tmp` the next write does not trip on (a
            // fresh name each time).
            Ok(file) => return Ok((file, RemoveOnDrop::new(path, Native::remove_file))),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => last = Some(error),
            Err(error) => return Err(error),
        }
    }
    Err(last.unwrap_or_else(|| std::io::Error::other("no temporary name was free")))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

    use localixd_os::Places as _;

    use super::*;

    /// A new folder and its real path, as a write is given one.
    fn folder() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::TempDir::new().unwrap();
        let path = Native::real(dir.path()).unwrap();
        (dir, path)
    }

    #[cfg(unix)]
    fn access_of(path: &Path) -> <Native as PrivateFiles>::Access {
        Native::access(&fs::metadata(path).unwrap())
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    // A file's access on Windows is its access list, which a file made in a private folder
    // takes from it: there an ordinary file and a private one have the same flags to compare.
    #[cfg(unix)]
    #[test]
    fn a_new_file_is_ordinary_its_folders_made_a_replaced_one_keeps_its_access() {
        let (_dir, dir) = folder();
        let path = dir.join("docs/a.sh");
        let made = replace(&path, b"one", None).unwrap();
        assert_eq!(access_of(&path), Native::ORDINARY);
        assert_eq!(made.size, 3);
        Native::make_private(&path).unwrap();
        let private = access_of(&path);
        assert_ne!(private, Native::ORDINARY);
        let next = replace(&path, b"two!", Some(&made.hash)).unwrap();
        assert_eq!(access_of(&path), private);
        assert_eq!(fs::read(&path).unwrap(), b"two!");
        assert_eq!(tree::read(&path, 64, 64).unwrap().hash, next.hash);
        assert_eq!(names(&dir.join("docs")), ["a.sh"]);
    }

    #[test]
    fn a_stale_or_missing_base_is_a_conflict_and_nothing_is_written() {
        let (_dir, dir) = folder();
        let path = dir.join("a.txt");
        let made = replace(&path, b"base", None).unwrap();
        for base in [None, Some("stale")] {
            let refused = replace(&path, b"other", base).unwrap_err();
            assert!(matches!(refused, Error::Conflict { .. }), "{refused}");
        }
        let gone = dir.join("gone.txt");
        let refused = replace(&gone, b"x", Some(&made.hash)).unwrap_err();
        assert!(matches!(refused, Error::Conflict { .. }), "{refused}");
        assert_eq!(fs::read(&path).unwrap(), b"base");
        assert_eq!(names(&dir), ["a.txt"]);
    }

    #[test]
    fn no_temporary_is_left_after_a_failure() {
        let (_dir, dir) = folder();
        let failed = beside(&dir, "a.txt", b"half", None, |temporary| {
            assert!(temporary.exists());
            Err(std::io::Error::other("the rename failed"))
        });
        assert!(failed.is_err());
        assert_eq!(names(&dir), Vec::<String>::new());
        // And a temporary that cannot be made (a folder only readable, set Unix's way: a test of
        // another system names its own) leaves nothing either.
        #[cfg(unix)]
        {
            let mode = <fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode;
            fs::set_permissions(&dir, mode(0o500)).unwrap();
            let refused = replace(&dir.join("b.txt"), b"x", None).unwrap_err();
            fs::set_permissions(&dir, mode(0o700)).unwrap();
            assert!(matches!(refused, Error::Io { .. }), "{refused}");
            assert_eq!(names(&dir), Vec::<String>::new());
        }
    }
}
