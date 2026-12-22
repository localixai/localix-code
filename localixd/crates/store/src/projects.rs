//! The `projects` table: the projects the person opened (`_ai.localix/projects/list`), each root
//! with its place among the pinned, when it was last opened and whether it held `.git` then.
//! A row no project reads from (an empty path, a negative number, a `repo` other than 0 and 1:
//! the file's owner damaged it) reads as nothing, never as an error (S4). The list is replaced
//! whole in one transaction, so a crash leaves the old list or the new one.

use localixd_contracts::store::ProjectRecord;
use rusqlite::{Row, TransactionBehavior, params};

use crate::sql::{exec, rows, stored, whole};
use crate::{Error, SqliteStore};

const READ: &str = "select path, pinned, opened, repo from projects order by path";
const CLEAR: &str = "delete from projects";
const INSERT: &str = "insert or replace into projects (path, pinned, opened, repo) \
                      values (?1, ?2, ?3, ?4)";

impl SqliteStore {
    /// Every project, in the order of their paths.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the read.
    pub(crate) fn projects(&self) -> Result<Vec<ProjectRecord>, Error> {
        rows(&self.conn, READ, [], "read projects", project)
    }

    /// Replaces the projects with `projects` in one transaction. A path repeated is kept once,
    /// its last record.
    ///
    /// # Errors
    /// [`Error::Sqlite`] when SQLite refuses the write; then the old list stays.
    pub(crate) fn set_projects(&mut self, projects: &[ProjectRecord]) -> Result<(), Error> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(Error::sqlite("begin saving projects"))?;
        exec(&tx, CLEAR, [], "clear projects")?;
        for project in projects {
            let row = params![
                project.path,
                project.pinned,
                stored(project.opened),
                project.repo
            ];
            exec(&tx, INSERT, row, "save a project")?;
        }
        tx.commit().map_err(Error::sqlite("commit projects"))
    }
}

/// A row as a project, or nothing when it is damaged.
fn project(row: &Row<'_>) -> rusqlite::Result<Option<ProjectRecord>> {
    let (path, pinned): (String, Option<i64>) = (row.get(0)?, row.get(1)?);
    let (opened, repo): (i64, i64) = (row.get(2)?, row.get(3)?);
    let pinned = pinned.map(u32::try_from).transpose();
    let (Ok(pinned), Some(opened), 0 | 1, false) = (pinned, whole(opened), repo, path.is_empty())
    else {
        return Ok(None);
    };
    Ok(Some(ProjectRecord {
        path,
        pinned,
        opened,
        repo: repo == 1,
    }))
}
