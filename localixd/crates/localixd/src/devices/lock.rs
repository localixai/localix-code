//! One change to access's files at a time (`access.toml`, `devices.json`): each is read whole,
//! changed and written over, so a change holds the lock of a file beside them from its first read
//! to its last write, against the daemon's other tasks and `localixd devices` in another process
//! alike. What writes the files takes [`Changing`], so no change is made without it; what only
//! reads them waits for nobody, as each is replaced whole. The lock is the system's (`flock`
//! through std), let go when the file is closed, by a process that ends too.

use std::fs::{File, OpenOptions};
use std::path::Path;

use localixd_os::{Native, PrivateFiles as _};

use super::DevicesError;

/// The locked file's name in the daemon's folder; it holds nothing.
pub(super) const LOCK_FILE: &str = "access.lock";

/// A change to access's files under way in one daemon's folder: theirs alone until dropped. Taken
/// once by a whole change, never inside another, which would wait for itself.
#[derive(Debug)]
pub(super) struct Changing<'home> {
    home: &'home Path,
    _held: File,
}

impl<'home> Changing<'home> {
    /// Waits for the change before this one to end and begins this one (blocking).
    ///
    /// # Errors
    /// [`DevicesError::Lock`] when the file cannot be opened or locked.
    pub(super) fn begin(home: &'home Path) -> Result<Self, DevicesError> {
        let path = home.join(LOCK_FILE);
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(false);
        let locked = Native::open_private(&mut options, &path).and_then(|file| {
            file.lock()?;
            Ok(file)
        });
        match locked {
            Ok(held) => Ok(Self { home, _held: held }),
            Err(source) => Err(DevicesError::Lock { path, source }),
        }
    }

    /// The daemon's folder.
    pub(super) const fn home(&self) -> &'home Path {
        self.home
    }
}
