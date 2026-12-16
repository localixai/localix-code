//! `relay-server migrate` and `session-server migrate` (AGENTS.md, "Migrations"): with the owner's URL,
//! every embedded migration not yet applied, in order, on one session bounded by `lock_timeout`
//! and `statement_timeout`. An applied migration it does not embed is a newer schema and is left
//! alone; an applied one whose checksum differs stops it before it applies anything.
//!
//! Two runs at once: the run that takes the advisory lock migrates, and a run that finds it taken
//! stops at once, having applied nothing. It never waits for the lock, because a run waiting inside
//! a statement holds a snapshot that a `CREATE INDEX CONCURRENTLY` of the other run would wait for.

use std::str::FromStr;

use sqlx::postgres::PgConnectOptions;
use sqlx::{Connection, PgConnection};

use crate::MigrationError;
use crate::schema::{Migrations, applied, first_changed, has_table, versions};

/// How long a statement of `migrate` waits for a table's lock before it gives up.
const LOCK_TIMEOUT: &str = "10s";
/// How long one statement of `migrate` may run, also for the files that cannot set their own.
const STATEMENT_TIMEOUT: &str = "15min";

/// Brings the database at `owner_url` to the head of `migrations`.
///
/// # Errors
/// `Url` and `Unreachable` before anything is read; `Busy` when another run holds the lock and
/// `Changed` when an applied migration differs, both having applied nothing; `Database` and
/// `Apply` when a query or a file fails.
pub async fn migrate(owner_url: &str, migrations: Migrations) -> Result<(), MigrationError> {
    let options = PgConnectOptions::from_str(owner_url)
        .map_err(MigrationError::Url)?
        .options([
            ("lock_timeout", LOCK_TIMEOUT),
            ("statement_timeout", STATEMENT_TIMEOUT),
        ]);
    let mut conn = PgConnection::connect_with(&options)
        .await
        .map_err(MigrationError::Unreachable)?;
    let result = locked(&mut conn, migrations).await;
    // Closing the session also releases its advisory lock.
    let closed = conn.close().await.map_err(MigrationError::Database);
    result.and(closed)
}

/// Takes the lock without waiting, checks the applied checksums, then applies what is missing.
async fn locked(conn: &mut PgConnection, migrations: Migrations) -> Result<(), MigrationError> {
    let took: bool = sqlx::query_scalar("SELECT pg_try_advisory_lock($1)")
        .bind(migrations.lock_key)
        .fetch_one(&mut *conn)
        .await
        .map_err(MigrationError::Database)?;
    if !took {
        return Err(MigrationError::Busy);
    }
    let Migrations {
        mut migrator,
        table,
        ..
    } = migrations;
    migrator.set_ignore_missing(true).set_locking(false);
    if has_table(conn, table)
        .await
        .map_err(MigrationError::Database)?
    {
        let rows = applied(conn, table)
            .await
            .map_err(MigrationError::Database)?;
        if let Some(version) = first_changed(&versions(&migrator), &rows) {
            return Err(MigrationError::Changed(version));
        }
    }
    migrator
        .run(&mut *conn)
        .await
        .map_err(MigrationError::Apply)
}
