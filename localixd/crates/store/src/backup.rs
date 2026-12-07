//! The copy a migration starts from (AGENTS.md M6): before the first step changes a file that
//! holds rows, the file is copied whole by `VACUUM INTO` to `<file>.bak-v<from>-<unix time>`
//! beside it, a name no copy had before (claimed with `create_new`, so none is overwritten),
//! its owner's alone like the file (0600 on Unix, S4), and synced to disk. When the copy cannot be made, the migration does
//! not start and the file is left as it was. The daemon deletes no copy: it cannot know when the
//! person no longer needs to go back, a format changes rarely, and each copy is the size of the
//! file; the person removes them.

use std::ffi::OsString;
use std::fs::OpenOptions;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use localixd_os::{Native, PrivateFiles as _};
use rusqlite::Connection;

use crate::Error;

/// How many names one second's copies may take (`-2`, `-3`… after the first): two daemons
/// migrating one file at once make two copies, never one over the other.
const MOST_NAMES: u32 = 64;

/// Copies the file `conn` has open to a new name beside `path`, and says where.
pub(crate) fn beside(conn: &Connection, path: &Path, from: u32) -> Result<PathBuf, Error> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs());
    let mut base = path.as_os_str().to_owned();
    base.push(format!(".bak-v{from}-{now}"));
    for nth in 1..=MOST_NAMES {
        let to = named(&base, nth);
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        match Native::open_private(&mut options, &to) {
            Ok(_claimed) => return copy(conn, path, to, from),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(failed(path, to, from, Box::new(error))),
        }
    }
    let taken = std::io::Error::new(ErrorKind::AlreadyExists, "every name for the copy is taken");
    Err(failed(path, named(&base, 1), from, Box::new(taken)))
}

/// The `nth` name: the base for the first, `-<nth>` after it.
fn named(base: &OsString, nth: u32) -> PathBuf {
    let mut name = base.clone();
    if nth > 1 {
        name.push(format!("-{nth}"));
    }
    PathBuf::from(name)
}

/// Writes the copy into the empty file claimed for it, then syncs it; a copy that failed is
/// removed, since only its failure is worth reporting.
fn copy(conn: &Connection, path: &Path, to: PathBuf, from: u32) -> Result<PathBuf, Error> {
    let Some(target) = to.to_str() else {
        let error = std::io::Error::new(ErrorKind::InvalidInput, "the copy's path is not UTF-8");
        return Err(abandoned(path, to, from, Box::new(error)));
    };
    if let Err(error) = conn.execute("vacuum into ?1", [target]) {
        return Err(abandoned(path, to, from, Box::new(error)));
    }
    // Opened to write, as a sync needs on Windows (a read-only handle is refused there).
    let written = OpenOptions::new().write(true).open(&to);
    if let Err(error) = written.and_then(|file| file.sync_all()) {
        return Err(abandoned(path, to, from, Box::new(error)));
    }
    Ok(to)
}

/// The copy's failure, its file removed first. A removal that fails leaves an empty or partial
/// copy with the `.bak` name, which the person can see is not one: the failure to copy is what
/// the error says.
fn abandoned(
    path: &Path,
    to: PathBuf,
    from: u32,
    source: Box<dyn std::error::Error + Send + Sync>,
) -> Error {
    drop(std::fs::remove_file(&to));
    failed(path, to, from, source)
}

fn failed(
    path: &Path,
    to: PathBuf,
    from: u32,
    source: Box<dyn std::error::Error + Send + Sync>,
) -> Error {
    Error::Backup {
        path: path.to_path_buf(),
        to,
        from,
        source,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_names_after_the_first_are_numbered() {
        let base = OsString::from("/h/daemon.db.bak-v5-10");
        assert_eq!(named(&base, 1), PathBuf::from("/h/daemon.db.bak-v5-10"));
        assert_eq!(named(&base, 2), PathBuf::from("/h/daemon.db.bak-v5-10-2"));
    }

    #[test]
    fn a_copy_takes_the_next_name_and_overwrites_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("daemon.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("create table t (x); insert into t values (1);")
            .unwrap();
        let first = beside(&conn, &path, 5).unwrap();
        let second = beside(&conn, &path, 5).unwrap();
        assert_ne!(first, second);
        for copy in [first, second] {
            let copied = Connection::open(&copy).unwrap();
            let rows: i64 = copied
                .query_row("select count(*) from t", [], |row| row.get(0))
                .unwrap();
            assert_eq!(rows, 1);
        }
    }

    #[test]
    fn a_copy_that_cannot_be_made_says_where_it_was_to_go() {
        let conn = Connection::open_in_memory().unwrap();
        let path = Path::new("/nonexistent/folder/daemon.db");
        let error = beside(&conn, path, 5).unwrap_err();
        assert!(matches!(error, Error::Backup { from: 5, .. }), "{error}");
        assert!(error.to_string().contains("daemon.db.bak-v5-"), "{error}");
    }
}
