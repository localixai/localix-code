//! The `favorites` table: the models the person starred, the first starred at the lowest position
//! (`_ai.localix/models/favorites`). A value is a model option's value, kept as it came; a row
//! that is no model value (the file's owner damaged it) reads as nothing, never as an error (S4).
//! The list is replaced whole in one transaction, so a crash leaves the old list or the new one.

use std::collections::HashSet;

use localixd_contracts::ext::models::ModelValue;
use rusqlite::{TransactionBehavior, params};

use crate::sql::{exec, rows};
use crate::{Error, SqliteStore};

const READ: &str = "select value from favorites order by position";
const CLEAR: &str = "delete from favorites";
const INSERT: &str = "insert into favorites (position, value) values (?1, ?2)";

impl SqliteStore {
    /// The starred values, the first starred first.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub fn favorites(&self) -> Result<Vec<ModelValue>, Error> {
        rows(&self.conn, READ, [], "read favorites", |row| {
            Ok(ModelValue::try_from(row.get::<_, String>(0)?).ok())
        })
    }

    /// Replaces the starred values with `values`, in their order, in one transaction. A value
    /// repeated is kept once, at its first place.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old list stays.
    pub fn set_favorites(&mut self, values: &[ModelValue]) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving favorites"))?;
        exec(&tx, CLEAR, [], "clear favorites")?;
        let mut seen = HashSet::with_capacity(values.len());
        let once = values
            .iter()
            .map(ModelValue::as_str)
            .filter(|value| seen.insert(*value));
        for (position, value) in (1_i64..).zip(once) {
            exec(&tx, INSERT, params![position, value], "save a favorite")?;
        }
        tx.commit().map_err(Error::sqlite("commit favorites"))
    }
}
