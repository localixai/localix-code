//! The runner that brings a file from its version to this daemon's, one step at a time (AGENTS.md
//! M4-M8). Before the first step, a file that holds rows is copied beside itself (`backup.rs`);
//! each step and its `pragma user_version` are one `BEGIN IMMEDIATE` transaction in which the
//! version is read again under the write lock, so two daemons opening one old file migrate it
//! once, and a step that fails leaves the file at the version before it. A step that rebuilds a
//! table runs with foreign keys off around its transaction and checks the file before it
//! commits, as SQLite's procedure for a table rebuild asks.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, Transaction, TransactionBehavior};

use crate::steps::{Kind, Step};
use crate::{Error, backup};

/// What opening a file did to its format: found at `from`, now at `to`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Migrated {
    /// The version the file was at.
    pub from: u32,
    /// The version it is at now, this daemon's.
    pub to: u32,
    /// The copy of the file as it was at `from`, beside it; none when it held no rows.
    pub backup: Option<PathBuf>,
}

/// The version in the file's `pragma user_version`.
pub(crate) fn version(conn: &Connection) -> Result<i32, Error> {
    conn.pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(Error::sqlite("read the store version"))
}

/// Takes every step above the file's version, in order; none to take is no migration.
pub(crate) fn run(
    conn: &mut Connection,
    path: &Path,
    steps: &[Step],
) -> Result<Option<Migrated>, Error> {
    let found = version(conn)?;
    // A negative version is all the conversion can fail on, and the error carries it.
    let from = u32::try_from(found).map_err(|_negative| Error::Unknown {
        path: path.to_path_buf(),
        found,
        oldest: crate::OLDEST_VERSION,
    })?;
    let pending: Vec<&Step> = steps.iter().filter(|step| step.version > from).collect();
    let Some(last) = pending.last() else {
        return Ok(None);
    };
    let to = last.version;
    let backup = if holds_rows(conn)? {
        Some(backup::beside(conn, path, from)?)
    } else {
        None
    };
    for step in pending {
        apply(conn, path, step)?;
    }
    Ok(Some(Migrated { from, to, backup }))
}

/// One step, wrapped as its kind asks. Foreign keys are set off before the transaction (inside
/// one the pragma does nothing) and set back as they were after it, whether it held or not.
fn apply(conn: &mut Connection, path: &Path, step: &Step) -> Result<(), Error> {
    match step.kind {
        Kind::Plain => in_transaction(conn, path, step),
        Kind::Rebuild => {
            let failed = Error::sqlite("set foreign keys for a rebuild");
            let enforced: bool = conn
                .pragma_query_value(None, "foreign_keys", |row| row.get(0))
                .map_err(&failed)?;
            conn.pragma_update(None, "foreign_keys", false)
                .map_err(&failed)?;
            let done = in_transaction(conn, path, step);
            let restored = conn
                .pragma_update(None, "foreign_keys", enforced)
                .map_err(&failed);
            done.and(restored)
        }
    }
}

fn in_transaction(conn: &mut Connection, path: &Path, step: &Step) -> Result<(), Error> {
    let failed = step_failed(path, step.version);
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(&failed)?;
    // Read again under the write lock: another daemon may have taken this step since.
    if i64::from(version(&tx)?) >= i64::from(step.version) {
        return Ok(());
    }
    tx.execute_batch(step.sql).map_err(&failed)?;
    if step.kind == Kind::Rebuild {
        checked(&tx, path, step.version)?;
    }
    tx.pragma_update(None, "user_version", step.version)
        .map_err(&failed)?;
    tx.commit().map_err(&failed)
}

/// After a rebuild, before its commit: no foreign key points at nothing and no page is damaged.
fn checked(tx: &Transaction<'_>, path: &Path, to: u32) -> Result<(), Error> {
    let failed = step_failed(path, to);
    let mut keys = tx.prepare("pragma foreign_key_check").map_err(&failed)?;
    let broken = keys
        .query_map([], |_row| Ok(()))
        .map_err(&failed)?
        .try_fold(0_usize, |count, row| row.map(|()| count.saturating_add(1)))
        .map_err(&failed)?;
    if broken > 0 {
        return Err(Error::Check {
            path: path.to_path_buf(),
            to,
            found: format!("{broken} rows whose foreign key points at nothing"),
        });
    }
    let quick: String = tx
        .query_row("pragma quick_check", [], |row| row.get(0))
        .map_err(&failed)?;
    if quick == "ok" {
        Ok(())
    } else {
        Err(Error::Check {
            path: path.to_path_buf(),
            to,
            found: quick,
        })
    }
}

/// Whether any table of the file holds a row: a file with none has nothing to keep a copy of.
fn holds_rows(conn: &Connection) -> Result<bool, Error> {
    let failed = Error::sqlite("look for rows before migrating");
    let mut tables = conn
        .prepare("select name from sqlite_schema where type = 'table' and name not like 'sqlite_%'")
        .map_err(&failed)?;
    let names = tables
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(&failed)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(&failed)?;
    for name in names {
        let quoted = name.replace('"', "\"\"");
        let any: bool = conn
            .query_row(
                &format!("select exists (select 1 from \"{quoted}\")"),
                [],
                |row| row.get(0),
            )
            .map_err(&failed)?;
        if any {
            return Ok(true);
        }
    }
    Ok(false)
}

fn step_failed(path: &Path, to: u32) -> impl Fn(rusqlite::Error) -> Error + '_ {
    move |source| Error::Step {
        path: path.to_path_buf(),
        to,
        source,
    }
}

#[cfg(test)]
mod tests;
