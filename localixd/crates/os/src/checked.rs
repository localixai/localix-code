//! The port of a file reached by a path that was checked. The path is absolute and real, every
//! link on it followed once and what it leads to decided on (S2). Between that look and the use of
//! the path a folder on it may be replaced by a link, so nothing here follows one: each call
//! reaches the file through the very folders the path names, or fails. A link at the path's end is
//! an entry like any other: it is moved, removed or read as a link, and never opened as a file.
//!
//! Windows has no such step for a whole path: there the end alone is not followed, and the folders
//! before it are as the path finds them.

use std::ffi::OsString;
use std::fs::{File, Metadata};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::files::PrivateFiles;

/// What an entry of a folder is, a link not followed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    /// A folder.
    Folder,
    /// A regular file.
    File,
    /// A link, whatever it leads to.
    Link,
    /// A named pipe, a socket, a device.
    Other,
}

impl EntryKind {
    /// What `meta` describes: the entry itself when a link was not followed to read it.
    #[must_use]
    pub fn of(meta: &Metadata) -> Self {
        if meta.is_symlink() {
            Self::Link
        } else if meta.is_dir() {
            Self::Folder
        } else if meta.is_file() {
            Self::File
        } else {
            Self::Other
        }
    }
}

/// One entry of a folder, as it is itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    /// Its name.
    pub name: OsString,
    /// What it is.
    pub kind: EntryKind,
    /// Its size in bytes.
    pub len: u64,
    /// When it was last changed, since the epoch; zero for a moment before it.
    pub modified: Duration,
}

/// Files and folders by their checked paths.
pub trait CheckedPaths: PrivateFiles {
    /// Opens the regular file at `path` to read, never blocking on a named pipe; none when a
    /// link, a folder, a pipe, a socket or a device is there, by the open file's own metadata.
    ///
    /// # Errors
    /// What the system said (`NotFound`, permission denied, a link on the way).
    fn open_file(path: &Path) -> io::Result<Option<(File, Metadata)>>;

    /// The entries of the folder at `path`, as many as `most` in the order the system lists them
    /// (one gone meanwhile left out), and how many names the folder held.
    ///
    /// # Errors
    /// What the system said.
    fn list(path: &Path, most: usize) -> io::Result<(Vec<Entry>, usize)>;

    /// Makes the file `path`, where nothing is yet, with `access`, open for writing.
    ///
    /// # Errors
    /// [`io::ErrorKind::AlreadyExists`] when something is there; what the system said.
    fn new_file(path: &Path, access: Self::Access) -> io::Result<File>;

    /// Makes the folder `path`, its parent there.
    ///
    /// # Errors
    /// [`io::ErrorKind::AlreadyExists`] when something is there; what the system said.
    fn new_folder(path: &Path) -> io::Result<()>;

    /// Where the link at `path` leads, as it is written.
    ///
    /// # Errors
    /// What the system said (not a link).
    fn read_link(path: &Path) -> io::Result<PathBuf>;

    /// Makes at `at`, where nothing is yet, what stands for a link to `target`: see
    /// [`PrivateFiles::link_inside`], whose bounds these are.
    ///
    /// # Errors
    /// What the system said.
    fn new_link(target: &Path, at: &Path, root: &Path, limit: u64) -> io::Result<u64>;

    /// Moves the entry `from` to `to` on the same volume, over a file there.
    ///
    /// # Errors
    /// What the system said.
    fn move_over(from: &Path, to: &Path) -> io::Result<()>;

    /// Moves the entry `from` (a file, a folder with what it holds, a link as itself) to `to` on
    /// the same volume, in one step of the system's that refuses when anything is at `to`: no
    /// entry made there between a look and the move is written over. Where the system or the disk
    /// has no such step, `to` is looked for first and the move made only if it is free.
    ///
    /// # Errors
    /// [`io::ErrorKind::AlreadyExists`] when something is at `to`; what the system said.
    fn move_new(from: &Path, to: &Path) -> io::Result<()>;

    /// Removes the file or link at `path`, a link as a link (never what it leads to), a link to a
    /// folder too, which Windows removes as a folder.
    ///
    /// # Errors
    /// What the system said.
    fn remove_file(path: &Path) -> io::Result<()>;

    /// Removes the folder at `path`, which must be empty.
    ///
    /// # Errors
    /// What the system said.
    fn remove_folder(path: &Path) -> io::Result<()>;

    /// Removes the folder at `path` with all it holds, a link in it as a link.
    ///
    /// # Errors
    /// What the system said; what was removed before it stays so.
    fn remove_all(path: &Path) -> io::Result<()>;
}
