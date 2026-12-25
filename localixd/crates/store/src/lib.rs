//! The store adapter, layer 2 (AGENTS.md R3): `localixd_contracts::store::Store` over SQLite in
//! the store's format (`STORE_VERSION`, WAL; `tests/fixtures/README.md`), so the daemon opens a
//! machine's `daemon.db` and keeps every session id clients hold. The tables: `sessions`,
//! `harness_facts`, `favorites`, `prefs`, `projects`, the work's `project_ids`, `work`,
//! `work_resources`, `work_steps` and `work_receipts`, and the queues' `queue` and `queue_spent`.
//! Files 0600 with their `-wal` and `-shm` (S4); a damaged entry read as nothing known. A file
//! of an older released format is migrated in place, step by step, a copy of it kept beside it
//! first; one of a newer or never released format is refused untouched (AGENTS.md M1-M9:
//! `steps.rs` the steps, `migrate.rs` the runner, `backup.rs` the copy).
//!
//! Synchronous by design: one owner holds the connection (P2) and the shell runs each call off
//! the async threads (async-spawn-blocking). Every write is one SQLite transaction, so a crash
//! between its statements leaves the old state or the new one, never a mix (`tests/store/crash.rs`
//! kills a writer at random moments and checks it). Durability: WAL with SQLite's default
//! `synchronous = FULL` (the WAL synced at every commit; on macOS a plain `fsync`, without
//! `F_FULLFSYNC`), so a write that returned survives the process's crash and, as far as the disk
//! keeps its word, a power cut.

mod backup;
mod error;
mod facts;
mod favorites;
mod file;
mod id;
mod migrate;
mod port;
mod prefs;
mod projects;
mod queue;
mod schema;
mod sessions;
mod sessions_listed;
mod sql;
mod steps;
mod work;

use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

pub use error::Error;
pub use migrate::Migrated;
pub use schema::{OLDEST_VERSION, STORE_VERSION};

/// The daemon's state on the machine: one SQLite file under the daemon's home (or memory, in
/// tests). Our session ids are random (UUID v4) and never
/// reveal the harness or its id.
#[derive(Debug)]
pub struct SqliteStore {
    conn: Connection,
    /// What opening the file did to its format, for the shell to log.
    migrated: Option<Migrated>,
}

impl SqliteStore {
    /// Opens the store at `path`, making it (mode 0600) and its tables when it is new, and
    /// migrating it to [`STORE_VERSION`] when it is of an older released format
    /// ([`SqliteStore::migrated`] says so).
    ///
    /// # Errors
    /// [`Error::Newer`] and [`Error::Unknown`] for a file of a format this daemon cannot read,
    /// untouched; [`Error::Backup`] when the copy a migration starts from cannot be made, the
    /// file untouched; [`Error::Step`] and [`Error::Check`] when a step fails, the file at the
    /// version before it; [`Error::Private`] when its mode cannot be set; [`Error::Sqlite`] when
    /// SQLite cannot open or prepare it.
    pub fn open(path: &Path) -> Result<Self, Error> {
        file::create_private(path)?;
        let conn = Connection::open(path).map_err(Error::sqlite("open"))?;
        let store = Self::prepared(conn, path)?;
        file::keep_private(path)?;
        Ok(store)
    }

    /// A store that lives in memory only, for tests.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite cannot make it.
    pub fn open_in_memory() -> Result<Self, Error> {
        let conn = Connection::open_in_memory().map_err(Error::sqlite("open"))?;
        Self::prepared(conn, Path::new(":memory:"))
    }

    fn prepared(mut conn: Connection, path: &Path) -> Result<Self, Error> {
        conn.busy_timeout(Duration::from_secs(5))
            .map_err(Error::sqlite("set the busy timeout"))?;
        let migrated = schema::prepare(&mut conn, path)?;
        // WAL, set after preparing, so a refused file is never changed.
        let disk = path != Path::new(":memory:");
        conn.pragma_update_and_check(None, "journal_mode", "wal", |row| {
            let mode: String = row.get(0)?;
            if disk && !mode.eq_ignore_ascii_case("wal") {
                return Err(rusqlite::Error::SqliteFailure(
                    rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_IOERR),
                    Some(format!("expected WAL journal_mode, got {mode}")),
                ));
            }
            Ok(())
        })
        .map_err(Error::sqlite("set the journal mode"))?;
        conn.pragma_update(None, "temp_store", "MEMORY")
            .map_err(Error::sqlite("set temp store"))?;
        if disk {
            // Bound WAL file size after checkpoints so spikes do not leave multi-hundred-MiB logs (S6).
            conn.pragma_update(None, "journal_size_limit", 67_108_864_i64)
                .map_err(Error::sqlite("set journal size limit"))?;
        }
        // What is deleted is overwritten, a person's message that left its queue among it (D5).
        conn.pragma_update_and_check(None, "secure_delete", "ON", |_| Ok(()))
            .map_err(Error::sqlite("enable secure delete"))?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(Error::sqlite("enable foreign keys"))?;
        Ok(Self { conn, migrated })
    }

    /// What opening the file did to its format: the version it was found at, this daemon's, and
    /// the copy kept beside it; none when the file was new or already current.
    #[must_use]
    pub const fn migrated(&self) -> Option<&Migrated> {
        self.migrated.as_ref()
    }

    /// Closes the file, checkpointing its WAL, and says whether SQLite could.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses to close it (the connection is dropped all the same).
    pub fn close(self) -> Result<(), Error> {
        self.conn.close().map_err(|(_conn, source)| Error::Sqlite {
            op: "close",
            source,
        })
    }
}
