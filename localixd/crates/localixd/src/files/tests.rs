//! The shell's files calls on a real tree, one module per group of calls, each case named after
//! what it checks. The reads alone (a listing's order, a read's text, git's or a walk's
//! listing composed by hand) are `crates/fs/tests/fs/`'s; here every case goes through
//! [`super::carry`], as the core's `ReadCall::Files` does.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a failed assertion is the test's failure"
)]

mod content;
mod entries;
mod follow;
mod own;
mod project;
mod repository;
mod search;
mod slice;
#[cfg(unix)]
mod swapped;

use std::path::{Path, PathBuf};

use localixd_contracts::ext::files::FilesErrorKind;
use localixd_core::{FilesCall, FilesDone, FilesFailure, FilesOp};
use tempfile::TempDir;

use super::FilesLink;
use crate::git::GitShell;

/// A fresh folder by its real path (`/private/var/...` on macOS, as the daemon's roots always
/// are), removed when dropped (test-fixture-raii).
pub(super) struct Folder {
    _dir: TempDir,
    pub(super) path: PathBuf,
}

impl Folder {
    pub(super) fn new() -> Self {
        let dir = TempDir::new().unwrap();
        let path = <localixd_os::Native as localixd_os::Places>::real(dir.path()).unwrap();
        Self { _dir: dir, path }
    }

    pub(super) fn at(&self, relative: &str) -> PathBuf {
        self.path.join(relative)
    }

    pub(super) fn root(&self) -> String {
        self.path.to_str().unwrap().to_owned()
    }

    /// Writes `relative` (its folders made), with `text`.
    pub(super) fn write(&self, relative: &str, text: &str) {
        let path = self.at(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    /// A symbolic link at `relative` to `to` (on Windows one needs Developer Mode or an
    /// administrator, and says whether it is to a folder).
    pub(super) fn link(&self, relative: &str, to: &Path) {
        let at = self.at(relative);
        #[cfg(unix)]
        std::os::unix::fs::symlink(to, &at).unwrap();
        #[cfg(windows)]
        {
            if at.parent().unwrap().join(to).is_dir() {
                std::os::windows::fs::symlink_dir(to, &at).unwrap();
            } else {
                std::os::windows::fs::symlink_file(to, &at).unwrap();
            }
        }
    }

    pub(super) fn text(&self, relative: &str) -> String {
        std::fs::read_to_string(self.at(relative)).unwrap()
    }
}

/// The shell, as the adapters hold it: the listings' task, started inside the test's runtime.
pub(super) struct Files(pub(super) FilesLink);

impl Files {
    pub(super) fn start() -> Self {
        let git = GitShell::new(Path::new("/nowhere"), &std::env::vars().collect());
        Self(FilesLink::start(git.base(), git.program(), None, None))
    }

    /// The shell of a daemon whose own folder is `home`, as `serve` makes it of that name.
    pub(super) fn owning(home: &Path) -> Self {
        let git = GitShell::new(home, &std::env::vars().collect());
        Self(FilesLink::start(
            git.base(),
            git.program(),
            None,
            Some(git.own()),
        ))
    }

    pub(super) async fn call(&self, root: &Folder, op: FilesOp) -> Result<FilesDone, FilesFailure> {
        let call = FilesCall {
            root: root.root(),
            op,
        };
        super::carry(&self.0, call).await
    }

    /// `"ok"`, or the refusal as `kind path`.
    pub(super) async fn said(&self, root: &Folder, op: FilesOp) -> String {
        match self.call(root, op).await {
            Ok(_) => "ok".to_owned(),
            Err(FilesFailure::Refused { kind, path }) => format!("{} {path}", name(kind)),
            Err(FilesFailure::Failed(words)) => format!("failed: {words}"),
        }
    }
}

/// A refusal's kind as the wire names it.
fn name(kind: FilesErrorKind) -> &'static str {
    match kind {
        FilesErrorKind::Outside => "outside",
        FilesErrorKind::Missing => "missing",
        FilesErrorKind::Conflict => "conflict",
        FilesErrorKind::NotAFile => "not-a-file",
        FilesErrorKind::NotAFolder => "not-a-folder",
        FilesErrorKind::Exists => "exists",
        FilesErrorKind::NotEmpty => "not-empty",
    }
}

/// A path the contract accepts, for an op.
pub(super) fn path<T: TryFrom<String>>(text: &str) -> T
where
    T::Error: std::fmt::Debug,
{
    T::try_from(text.to_owned()).unwrap()
}
