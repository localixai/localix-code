//! The store's files are the person's alone (S4): they map sessions to folders and keep what each
//! harness last said. The database file is made its owner's alone (0600 on Unix, by the system's
//! `localixd_os::PrivateFiles`, R6) before SQLite opens it, so SQLite gives its WAL and
//! shared-memory files the same mode when it makes them; all three are made private again after
//! opening all the same, in case one was made earlier under another mode.

use std::fs::OpenOptions;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use localixd_os::{Native, PrivateFiles as _};

use crate::Error;

/// Makes the file its owner's alone if it is missing, and narrows it if it was open to others.
pub(crate) fn create_private(path: &Path) -> Result<(), Error> {
    let mut options = OpenOptions::new();
    options.append(true).create(true);
    Native::open_private(&mut options, path).map_err(private(path))?;
    Native::make_private(path).map_err(private(path))
}

/// Makes the file and its `-wal` and `-shm`, those that exist, their owner's alone.
pub(crate) fn keep_private(path: &Path) -> Result<(), Error> {
    for file in [
        path.to_path_buf(),
        beside(path, "-wal"),
        beside(path, "-shm"),
    ] {
        match Native::make_private(&file) {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(private(&file)(error)),
        }
    }
    Ok(())
}

/// The path of one of SQLite's files beside the database: its name with `suffix` added.
fn beside(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

fn private(path: &Path) -> impl Fn(std::io::Error) -> Error {
    move |source| Error::Private {
        path: path.to_path_buf(),
        source,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wal_files_sit_beside_the_database_with_sqlite_names() {
        assert_eq!(
            beside(Path::new("/h/daemon.db"), "-wal"),
            PathBuf::from("/h/daemon.db-wal")
        );
    }
}
