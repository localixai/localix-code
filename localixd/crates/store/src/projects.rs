//! The `projects` table: the projects the person opened (`_ai.localix/projects/list`), each root
//! with its place among the pinned, when it was last opened and whether it held `.git` then.
//! This adapter knows storage only: a row the caller's own types refuse on the way out (a
//! negative number, a path that is empty) is the caller's to drop (a row the file's owner
//! damaged reads as nothing, never as an error: S4). The list is replaced whole in one
//! transaction, so a crash leaves the old list or the new one.

use rusqlite::{TransactionBehavior, params};

use crate::{Error, SqliteStore};

const READ: &str = "select path, pinned, opened, repo from projects order by path";
const CLEAR: &str = "delete from projects";
const INSERT: &str = "insert or replace into projects (path, pinned, opened, repo) \
                      values (?1, ?2, ?3, ?4)";

/// One row as SQLite keeps it: the path, the pin's place, when opened, and `repo` (0 or 1).
pub(crate) type ProjectRow = (String, Option<i64>, i64, i64);

impl SqliteStore {
    /// Every project's row, in the order of their paths.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub(crate) fn projects(&self) -> Result<Vec<ProjectRow>, Error> {
        let mut statement = self
            .conn
            .prepare_cached(READ)
            .map_err(Error::sqlite("read projects"))?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(Error::sqlite("read projects"))?;
        rows.collect::<Result<_, _>>()
            .map_err(Error::sqlite("read projects"))
    }

    /// Replaces the projects with `rows` in one transaction. A path repeated is kept once, its
    /// last row.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old list stays.
    pub(crate) fn set_projects(&mut self, rows: &[ProjectRow]) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving projects"))?;
        tx.execute(CLEAR, [])
            .map_err(Error::sqlite("clear projects"))?;
        {
            let mut insert = tx
                .prepare_cached(INSERT)
                .map_err(Error::sqlite("save projects"))?;
            for (path, pinned, opened, repo) in rows {
                insert
                    .execute(params![path, pinned, opened, repo])
                    .map_err(Error::sqlite("save a project"))?;
            }
        }
        tx.commit().map_err(Error::sqlite("commit projects"))
    }
}
