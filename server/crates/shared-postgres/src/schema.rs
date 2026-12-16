//! The migrations a binary embeds and what its table of applied ones says: the check at start
//! (AGENTS.md, "Migrations") and the checksums `migrate` holds before it applies anything. A row
//! the binary does not embed is a newer schema and is allowed.

use sqlx::migrate::Migrator;
use sqlx::{PgConnection, PgPool};

use crate::SchemaError;

/// One context's migrations: the embedded files, set to their table, the table's qualified name
/// for the queries here, and the advisory lock only its `migrate` takes.
pub struct Migrations {
    /// The embedded migrations, their table set (`Migrator::dangerous_set_table_name`).
    pub migrator: Migrator,
    /// That table, schema-qualified (`public._sqlx_migrations`, `session._sqlx_migrations`).
    pub table: &'static str,
    /// The advisory lock key of this context's runner.
    pub lock_key: i64,
}

impl std::fmt::Debug for Migrations {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Migrations")
            .field("table", &self.table)
            .finish_non_exhaustive()
    }
}

/// One row of `_sqlx_migrations`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Applied {
    /// The file's number.
    pub(crate) version: i64,
    /// Whether it was applied to its end.
    pub(crate) success: bool,
    /// The SHA-384 of the file's bytes.
    pub(crate) checksum: Vec<u8>,
}

/// What an embedded migration is against the rows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Mismatch {
    /// No row says it was applied to its end.
    NotApplied(i64),
    /// Its row carries another checksum.
    Changed(i64),
}

/// The version and checksum of every embedded forward migration, in order.
pub(crate) fn versions(migrator: &Migrator) -> Vec<(i64, Vec<u8>)> {
    migrator
        .iter()
        .filter(|m| !m.migration_type.is_down_migration())
        .map(|m| (m.version, m.checksum.to_vec()))
        .collect()
}

/// The first embedded migration whose row carries another checksum: `migrate` refuses then.
pub(crate) fn first_changed(embedded: &[(i64, Vec<u8>)], applied: &[Applied]) -> Option<i64> {
    embedded.iter().find_map(|(version, checksum)| {
        applied
            .iter()
            .any(|a| a.version == *version && a.checksum != *checksum)
            .then_some(*version)
    })
}

/// The first embedded migration not applied as this binary embeds it: the service refuses then.
pub(crate) fn first_mismatch(embedded: &[(i64, Vec<u8>)], applied: &[Applied]) -> Option<Mismatch> {
    embedded.iter().find_map(|(version, checksum)| {
        match applied.iter().find(|a| a.version == *version) {
            Some(a) if a.checksum != *checksum => Some(Mismatch::Changed(*version)),
            Some(a) if a.success => None,
            Some(_) | None => Some(Mismatch::NotApplied(*version)),
        }
    })
}

/// Whether the table of applied migrations exists.
pub(crate) async fn has_table(conn: &mut PgConnection, table: &str) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>("SELECT to_regclass($1) IS NOT NULL")
        .bind(table)
        .fetch_one(conn)
        .await
}

/// Every row of the table of applied migrations, by version.
pub(crate) async fn applied(
    conn: &mut PgConnection,
    table: &str,
) -> Result<Vec<Applied>, sqlx::Error> {
    // The table's name is one of the binaries' own constants, never input.
    let sql = format!("SELECT version, success, checksum FROM {table} ORDER BY version");
    let rows: Vec<(i64, bool, Vec<u8>)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .fetch_all(conn)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(version, success, checksum)| Applied {
            version,
            success,
            checksum,
        })
        .collect())
}

/// Whether the database behind `pool` holds every migration of `migrations`, applied to its end
/// and unchanged; it reads their table and changes nothing.
///
/// # Errors
/// `NotMigrated` without `_sqlx_migrations`, `NotApplied` or `Changed` for the first embedded
/// migration that is not there as embedded, `Unreadable` when the table cannot be read.
pub async fn check_schema(pool: &PgPool, migrations: &Migrations) -> Result<(), SchemaError> {
    let mut conn = pool.acquire().await.map_err(SchemaError::Unreadable)?;
    if !has_table(&mut conn, migrations.table)
        .await
        .map_err(SchemaError::Unreadable)?
    {
        return Err(SchemaError::NotMigrated);
    }
    let rows = applied(&mut conn, migrations.table)
        .await
        .map_err(SchemaError::Unreadable)?;
    match first_mismatch(&versions(&migrations.migrator), &rows) {
        None => Ok(()),
        Some(Mismatch::NotApplied(v)) => Err(SchemaError::NotApplied(v)),
        Some(Mismatch::Changed(v)) => Err(SchemaError::Changed(v)),
    }
}

#[cfg(test)]
#[path = "schema_tests.rs"]
mod tests;
