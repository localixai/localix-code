//! A file being written, removed when what writes it gives up: every way out but the last one,
//! where it is whole or moved into its place, leaves nothing half made at its path.

use std::io;
use std::path::{Path, PathBuf};

/// Removes a file its owner made when dropped, unless kept. Made only once the file is: what was
/// at the path before is never touched.
#[derive(Debug)]
pub struct RemoveOnDrop {
    path: PathBuf,
    /// How it is removed: a path that was checked by [`crate::CheckedPaths::remove_file`], which
    /// follows no link on it; one that may go through a link by std's.
    remove: fn(&Path) -> io::Result<()>,
    kept: bool,
}

impl RemoveOnDrop {
    /// The file made at `path`, removed by `remove`.
    pub fn new(path: impl Into<PathBuf>, remove: fn(&Path) -> io::Result<()>) -> Self {
        Self {
            path: path.into(),
            remove,
            kept: false,
        }
    }

    /// Where the file is.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The file is finished: it stays.
    pub fn keep(mut self) {
        self.kept = true;
    }
}

impl Drop for RemoveOnDrop {
    fn drop(&mut self) {
        if !self.kept {
            // Best effort: it may be gone already, and why the write failed is what is said.
            let _gone = (self.remove)(&self.path);
        }
    }
}
