//! The `favorites` table: the models the person starred, the first starred at the lowest position
//! (`_ai.localix/models/favorites`). A value is a model option's value, kept as it came; this
//! adapter knows storage only, and a value the caller's own type refuses on the way out is the
//! caller's to drop (a row the file's owner damaged reads as a value, never as an error: S4).
//! The list is replaced whole in one transaction, so a crash leaves the old list or the new one.

use rusqlite::{TransactionBehavior, params};

use crate::{Error, SqliteStore};

const READ: &str = "select value from favorites order by position";
const CLEAR: &str = "delete from favorites";
const INSERT: &str = "insert into favorites (position, value) values (?1, ?2)";

impl SqliteStore {
    /// The starred values, the first starred first.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn favorites(&self) -> Result<Vec<String>, Error> {
        let mut statement = self
            .conn
            .prepare_cached(READ)
            .map_err(Error::sqlite("read favorites"))?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(Error::sqlite("read favorites"))?;
        rows.collect::<Result<_, _>>()
            .map_err(Error::sqlite("read favorites"))
    }

    /// Replaces the starred values with `values`, in their order, in one transaction. A value
    /// repeated is kept once, at its first place.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old list stays.
    pub fn set_favorites(&mut self, values: &[String]) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving favorites"))?;
        tx.execute(CLEAR, [])
            .map_err(Error::sqlite("clear favorites"))?;
        {
            let mut insert = tx
                .prepare_cached(INSERT)
                .map_err(Error::sqlite("save favorites"))?;
            let mut seen = std::collections::HashSet::with_capacity(values.len());
            let once = values.iter().filter(|value| seen.insert(value.as_str()));
            for (position, value) in (1_i64..).zip(once) {
                insert
                    .execute(params![position, value])
                    .map_err(Error::sqlite("save a favorite"))?;
            }
        }
        tx.commit().map_err(Error::sqlite("commit favorites"))
    }
}
