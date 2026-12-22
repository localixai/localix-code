//! `localixd-fs`'s tests: the cases that need the machine (a real tree with real links, a real
//! watch, git's real output, a session file being written), with `localixd-files`'s machines
//! composed as the shell composes them ([`shell::Shell`]).
//!
//! The watch tests drive the machine's own watch (`FSEvents`, inotify), which starts listening a
//! moment after it is opened and lags under a machine's full test load: they write a marker
//! until the watch has said it (a write before the system's stream started is never said), and
//! give each wait seconds, not milliseconds.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a failed assertion is the test's failure"
)]

#[cfg(unix)]
mod access;
mod archive;
mod bounded;
#[cfg(unix)]
mod copy;
mod find;
mod guard;
mod hub;
mod list;
mod looks;
mod names;
mod print;
mod read;
mod search;
mod shell;
mod watch;

use std::path::{Path, PathBuf};

use tempfile::TempDir;

/// A fresh folder under the system's temporary one, by its real path (`/private/var/...` on
/// macOS, as the daemon's roots always are), removed when dropped (test-fixture-raii).
pub(crate) struct Folder {
    _dir: TempDir,
    pub(crate) path: PathBuf,
}

impl Folder {
    pub(crate) fn new() -> Self {
        let dir = TempDir::new().unwrap();
        let path = <localixd_os::Native as localixd_os::Places>::real(dir.path()).unwrap();
        Self { _dir: dir, path }
    }

    pub(crate) fn at(&self, relative: &str) -> PathBuf {
        self.path.join(relative)
    }

    /// Writes `relative` (its folders made), with `text`.
    pub(crate) fn write(&self, relative: &str, text: &str) -> PathBuf {
        let path = self.at(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        path
    }

    /// A symbolic link at `relative` to `to` (on Windows one needs Developer Mode or an
    /// administrator, and says whether it is to a folder).
    pub(crate) fn link(&self, relative: &str, to: &Path) {
        let at = self.at(relative);
        #[cfg(unix)]
        std::os::unix::fs::symlink(to, &at).unwrap();
        #[cfg(windows)]
        {
            // The system follows a relative link's target only with its own separator.
            let to = PathBuf::from(to.to_string_lossy().replace('/', "\\"));
            let folder = at.parent().unwrap().join(&to).is_dir();
            if folder {
                std::os::windows::fs::symlink_dir(&to, &at).unwrap();
            } else {
                std::os::windows::fs::symlink_file(&to, &at).unwrap();
            }
        }
    }
}
