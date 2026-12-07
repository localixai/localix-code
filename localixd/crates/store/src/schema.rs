//! The file's format, a contract of its own (`tests/fixtures/README.md`): the tables the steps
//! make (`steps.rs`), and [`STORE_VERSION`] in `pragma user_version`, so every build opens a file
//! any build of the same version wrote. A change to the format is a new step, which raises
//! [`STORE_VERSION`]; a file of an older released version is migrated in place, a copy kept
//! beside it (`migrate.rs`), and one of a newer or never released version is refused untouched
//! (AGENTS.md, "Migrations of the store").

use std::path::Path;

use rusqlite::{Connection, TransactionBehavior};

use crate::Error;
use crate::migrate::{self, Migrated};
use crate::steps::{BASELINE, BASELINE_VERSION, LATEST, STEPS};

/// The format this daemon writes and reads, kept in `pragma user_version`: the version the last
/// step produces.
pub const STORE_VERSION: u32 = LATEST;

/// The oldest format this daemon migrates from: the one every released daemon up to 0.6.1 wrote.
pub const OLDEST_VERSION: u32 = BASELINE_VERSION;

/// Makes a new file's tables, migrates an older one, refuses one it cannot read. Says what it
/// migrated; a file made here is not said to be migrated.
pub(crate) fn prepare(conn: &mut Connection, path: &Path) -> Result<Option<Migrated>, Error> {
    let found = admitted(migrate::version(conn)?, path)?;
    if found == STORE_VERSION {
        return Ok(None);
    }
    if found == 0 {
        make(conn)?;
        // Read again: another daemon may have made it, even a newer one.
        admitted(migrate::version(conn)?, path)?;
        migrate::run(conn, path, STEPS)?;
        return Ok(None);
    }
    migrate::run(conn, path, STEPS)
}

/// The file's version when this daemon can open it: none yet (0), or a released one up to its
/// own. Anything else is refused before a byte is written (M5).
fn admitted(found: i32, path: &Path) -> Result<u32, Error> {
    match u32::try_from(found) {
        Ok(found) if found == 0 || (OLDEST_VERSION..=STORE_VERSION).contains(&found) => Ok(found),
        Ok(found) if found > STORE_VERSION => Err(Error::Newer {
            path: path.to_path_buf(),
            found,
            latest: STORE_VERSION,
        }),
        Ok(_) | Err(_) => Err(Error::Unknown {
            path: path.to_path_buf(),
            found,
            oldest: OLDEST_VERSION,
        }),
    }
}

/// The baseline's tables and version in one transaction: a crash or a failure part way leaves an
/// empty file, never tables without a version (which no later open could prepare). Immediate:
/// the version is read again under the write lock, so two daemons opening one new file make its
/// tables once.
fn make(conn: &mut Connection) -> Result<(), Error> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(Error::sqlite("begin making the tables"))?;
    if migrate::version(&tx)? != 0 {
        return Ok(());
    }
    tx.execute_batch(BASELINE)
        .map_err(Error::sqlite("make the tables"))?;
    tx.commit().map_err(Error::sqlite("commit the tables"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version(conn: &Connection) -> i32 {
        migrate::version(conn).unwrap()
    }

    #[test]
    fn a_new_file_is_made_at_the_version_it_is_read_with() {
        let mut conn = Connection::open_in_memory().unwrap();
        assert_eq!(prepare(&mut conn, Path::new(":memory:")).unwrap(), None);
        assert_eq!(u32::try_from(version(&conn)).unwrap(), STORE_VERSION);
        assert!(BASELINE.contains(&format!("pragma user_version = {OLDEST_VERSION};")));
    }

    #[test]
    fn a_prepared_file_is_prepared_again_without_change() {
        let mut conn = Connection::open_in_memory().unwrap();
        prepare(&mut conn, Path::new(":memory:")).unwrap();
        assert_eq!(prepare(&mut conn, Path::new(":memory:")).unwrap(), None);
        assert_eq!(u32::try_from(version(&conn)).unwrap(), STORE_VERSION);
    }

    #[test]
    fn only_none_and_the_released_versions_are_admitted() {
        let path = Path::new("/h/daemon.db");
        let latest = i32::try_from(STORE_VERSION).unwrap();
        let oldest = i32::try_from(OLDEST_VERSION).unwrap();
        for found in [0, oldest, latest] {
            assert!(admitted(found, path).is_ok(), "{found}");
        }
        assert!(matches!(
            admitted(latest + 1, path),
            Err(Error::Newer { .. })
        ));
        for found in [-1, 1, oldest - 1] {
            assert!(
                matches!(admitted(found, path), Err(Error::Unknown { .. })),
                "{found}"
            );
        }
    }
}
