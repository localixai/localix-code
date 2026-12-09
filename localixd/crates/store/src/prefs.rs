//! The `prefs` table: the settings the person's clients keep (`_ai.localix/prefs/get`), each key
//! with its value as JSON text. This adapter knows storage only: a key the caller's own type
//! refuses, or a value that is not JSON, on the way out is the caller's to drop (a row the
//! file's owner damaged reads as nothing, never as an error: S4). One key is written or removed
//! per call, in one transaction, so a crash leaves the old value or the new one.

use rusqlite::params;

use crate::{Error, SqliteStore};

const READ: &str = "select key, value from prefs order by key";
const UPSERT: &str =
    "insert into prefs (key, value) values (?1, ?2) on conflict (key) do update set value = ?2";
const DELETE: &str = "delete from prefs where key = ?1";

impl SqliteStore {
    /// Every key kept with its value's text, in the order of the keys.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn prefs(&self) -> Result<Vec<(String, String)>, Error> {
        let mut statement = self
            .conn
            .prepare_cached(READ)
            .map_err(Error::sqlite("read prefs"))?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(Error::sqlite("read prefs"))?;
        rows.collect::<Result<_, _>>()
            .map_err(Error::sqlite("read prefs"))
    }

    /// Keeps `value` (JSON text) under `key`, over any value it had; `None` forgets the key.
    /// One statement, so SQLite's own transaction around it makes it whole.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old value stays.
    pub fn set_pref(&mut self, key: &str, value: Option<&str>) -> Result<(), Error> {
        match value {
            Some(value) => self
                .conn
                .prepare_cached(UPSERT)
                .and_then(|mut upsert| upsert.execute(params![key, value]))
                .map_err(Error::sqlite("save a pref"))?,
            None => self
                .conn
                .prepare_cached(DELETE)
                .and_then(|mut delete| delete.execute(params![key]))
                .map_err(Error::sqlite("remove a pref"))?,
        };
        Ok(())
    }
}
