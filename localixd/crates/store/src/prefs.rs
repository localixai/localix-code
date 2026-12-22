//! The `prefs` table: the settings the person's clients keep (`_ai.localix/prefs/get`), each key
//! with its value as JSON text. A row whose key is no key or whose value is no JSON (the file's
//! owner damaged it) reads as nothing, never as an error (S4). One key is written or removed
//! per call, in one transaction, so a crash leaves the old value or the new one.

use localixd_contracts::ext::prefs::{PrefKey, Prefs};
use rusqlite::params;
use serde_json::Value;

use crate::sql::{exec, rows};
use crate::{Error, SqliteStore};

const READ: &str = "select key, value from prefs order by key";
const UPSERT: &str =
    "insert into prefs (key, value) values (?1, ?2) on conflict (key) do update set value = ?2";
const DELETE: &str = "delete from prefs where key = ?1";

impl SqliteStore {
    /// Every setting kept, by its key.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn prefs(&self) -> Result<Prefs, Error> {
        let kept = rows(&self.conn, READ, [], "read prefs", |row| {
            let (key, value): (String, String) = (row.get(0)?, row.get(1)?);
            Ok(PrefKey::try_from(key)
                .ok()
                .zip(serde_json::from_str(&value).ok()))
        })?;
        Ok(kept.into_iter().collect())
    }

    /// Keeps `value` under `key`, over any value it had; `None` forgets the key.
    /// One statement, so SQLite's own transaction around it makes it whole.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old value stays.
    pub fn set_pref(&mut self, key: &PrefKey, value: Option<&Value>) -> Result<(), Error> {
        let key = key.as_str();
        match value {
            Some(value) => {
                let row = params![key, value.to_string()];
                exec(&self.conn, UPSERT, row, "save a pref")
            }
            None => exec(&self.conn, DELETE, [key], "remove a pref"),
        }
    }
}
