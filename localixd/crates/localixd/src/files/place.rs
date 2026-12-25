//! Where one files call works: a root by its real path and, when it is above it, the daemon's own
//! folder, which no call reaches (S2). A path is kept inside the root, and out of that folder, by
//! where it really leads (`localixd-files`'s `resolve_inside` with `localixd-fs`'s
//! `real_or_nearest`), so another case of a name or a link into the folder is refused as the
//! folder is; the links the daemon itself goes by to its folder are kept as it is ([`Own`]). The
//! gate refuses a root in the folder; this holds for one above it. What a call makes or writes is
//! kept out of a repository's own folder too ([`Place::made`]).
//!
//! Blocking calls, as those of [`super::ops`] they are part of.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use localixd_contracts::ext::files::FilesErrorKind;
use localixd_core::{FilesFailure, FolderRead};
use localixd_files::paths::{
    Resolved, folder_of, in_git_folder, inside, is_entry_name, resolve_inside,
};
use localixd_fs::{Error, tree};
use localixd_os::{Native, Places as _};

use super::failure::{refused, told, unresolved};
use crate::own::Own;

/// A call's root, and the folder in it no call reaches.
#[derive(Debug, Clone)]
pub struct Place {
    root: PathBuf,
    /// The daemon's own folder; none where there is no daemon's folder to keep.
    own: Option<Arc<Own>>,
}

impl Place {
    /// The root `root`, a real path, with `own` kept out of every call's reach.
    #[must_use]
    pub fn new(root: impl Into<PathBuf>, own: Option<Arc<Own>>) -> Self {
        Self {
            root: root.into(),
            own,
        }
    }

    /// The root.
    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Whether `real` is the daemon's own folder, a link it goes by to it, or in either.
    fn is_own(&self, real: &Path) -> bool {
        self.own.as_deref().is_some_and(|own| own.holds(real))
    }

    /// Where `path` is inside the root: the call works on the real path checked here, so a folder
    /// on it replaced by a link meanwhile is not followed (`localixd_os::CheckedPaths`).
    ///
    /// # Errors
    /// `outside` when it would leave the root or reach the daemon's own folder, or
    /// `not-a-folder` when a file stands on the way, about `path`.
    pub fn resolve(&self, path: &str) -> Result<Resolved, FilesFailure> {
        let resolved = resolve_inside(&self.root, path, tree::real_or_nearest)
            .map_err(|refusal| unresolved(path, refusal))?;
        if self.is_own(&resolved.real) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        Ok(resolved)
    }

    /// The same for a file: a link is not one, even to a file inside the root.
    ///
    /// # Errors
    /// As [`Place::resolve`]'s, and `not-a-file` for a link.
    pub fn file(&self, path: &str) -> Result<Resolved, FilesFailure> {
        let resolved = self.resolve(path)?;
        if is_link(&resolved.named) {
            return Err(refused(FilesErrorKind::NotAFile, path));
        }
        Ok(resolved)
    }

    /// `target`, what the call names as `path` and would write or make, when it may be: what
    /// decides which repository git reads, and what git runs there, is changed by git alone, in a
    /// git folder of any name (`in_git_folder`). The root counts, as does where a link leads.
    /// Reading it, moving it away and deleting it are as for any entry.
    ///
    /// # Errors
    /// `outside` about `path` when it is in a git folder, is a `.git`, or would make its folder a
    /// git one.
    pub fn made(&self, path: &str, target: Resolved) -> Result<Resolved, FilesFailure> {
        let flavor = crate::platform::paths();
        let git = |path: &Path| in_git_folder(path, flavor, is_there);
        if git(&target.named) || git(&target.real) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        Ok(target)
    }

    /// What a call on `at` is told of `error`, which names a real path: the path as the call named
    /// it, for what is at or under one of `at` or the folder it is in.
    #[must_use]
    pub fn told(&self, at: &[&Resolved], error: &Error) -> FilesFailure {
        told(&self.root, error, |real| {
            let named = |at: &&Resolved| match real.strip_prefix(&at.real) {
                Ok(rest) if rest.as_os_str().is_empty() => Some(at.named.clone()),
                Ok(rest) => Some(at.named.join(rest)),
                Err(_above) => (at.real.parent() == Some(real))
                    .then(|| at.named.parent().map(Path::to_path_buf))
                    .flatten(),
            };
            (at.iter().find_map(named)).unwrap_or_else(|| real.to_path_buf())
        })
    }

    /// An entry by its name in its folder, the folder resolved inside the root: a refusal is about
    /// the folder, or about `path` when the entry is the daemon's own folder.
    ///
    /// # Errors
    /// As [`Place::resolve`]'s.
    pub fn entry(&self, path: &str) -> Result<Resolved, FilesFailure> {
        self.named(path).map(|(entry, _itself)| entry)
    }

    /// The same for an entry that goes with all it holds (moved, copied, deleted): a folder the
    /// daemon's own is in is refused too.
    ///
    /// # Errors
    /// As [`Place::entry`]'s.
    pub fn whole_entry(&self, path: &str) -> Result<Resolved, FilesFailure> {
        let (entry, itself) = self.named(path)?;
        if self.own.as_deref().is_some_and(|own| own.is_in(&itself)) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        Ok(entry)
    }

    /// The entry `path` names, in its folder's real path, and its own real path: for a link, an
    /// entry of its own whatever it leads to, and for what is not there, its name in that folder.
    fn named(&self, path: &str) -> Result<(Resolved, PathBuf), FilesFailure> {
        let name = path.rsplit_once('/').map_or(path, |(_, name)| name);
        if !is_entry_name(name) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        let folder = self.resolve(folder_of(path))?;
        let entry = Resolved {
            named: folder.named.join(name),
            real: folder.real.join(name),
        };
        if !inside(&entry.real, &self.root) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        let itself = if is_link(&entry.real) {
            entry.real.clone()
        } else {
            Native::real(&entry.real).unwrap_or_else(|_unread| entry.real.clone())
        };
        if self.is_own(&itself) {
            return Err(refused(FilesErrorKind::Outside, path));
        }
        Ok((entry, itself))
    }
}

/// What is at `path`: a folder by its real path, links followed, or why not. Access decides on
/// the real path, so a folder the system gives none for is missing, never taken as written.
pub(crate) fn folder(path: &Path) -> FolderRead {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_dir() => localixd_fs::view::real(path)
            .map_or(FolderRead::Missing, |real| {
                FolderRead::Real(real.to_string_lossy().into_owned())
            }),
        Ok(_) => FolderRead::NotAFolder,
        Err(_) => FolderRead::Missing,
    }
}

/// Whether anything is at `path` itself, a link that leads nowhere too.
fn is_there(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}

/// Whether a link is at `path` itself.
fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_symlink())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

    use super::*;

    /// A folder is decided on by its real path, so one the system will not give it for is not
    /// there: on macOS a folder named by its number on its volume (`/.vol`).
    #[cfg(target_os = "macos")]
    #[test]
    fn a_folder_with_no_real_path_is_missing() {
        use localixd_os::PrivateFiles as _;
        let dir = tempfile::TempDir::new().unwrap();
        let id = Native::file_id(dir.path()).unwrap();
        let named = format!("/.vol/{}/{}", id.device, id.index);
        assert!(std::fs::metadata(&named).unwrap().is_dir());
        assert_eq!(folder(Path::new(&named)), FolderRead::Missing);
    }

    #[test]
    fn an_entry_is_refused_for_a_drive_prefix_and_a_step_up() {
        let dir = tempfile::tempdir().unwrap();
        let root = Native::real(dir.path()).unwrap();
        let place = Place::new(root.clone(), None);
        for bad in ["C:secret", "sub/D:secret", "..", ".", "a\\b", ""] {
            let err = place.entry(bad).unwrap_err();
            assert!(
                matches!(
                    err,
                    FilesFailure::Refused {
                        kind: FilesErrorKind::Outside,
                        ..
                    }
                ),
                "{bad}: {err:?}"
            );
        }
        let ok = place.entry("2026-12-17T12:00:00.log").unwrap();
        assert_eq!(ok.real, root.join("2026-12-17T12:00:00.log"));
    }
}
