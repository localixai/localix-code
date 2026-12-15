//! The migrations this binary embeds and what `_sqlx_migrations` says was applied: the check at
//! start (AGENTS.md, "Migrations") and the checksums `migrate` holds before it
//! applies anything. A row the binary does not embed is a newer schema and is allowed.

use sqlx::migrate::Migrator;
use sqlx::{PgConnection, PgPool};

use crate::SchemaError;

/// sqlx's table of applied migrations, in `public` (its default name and place).
const TABLE: &str = "public._sqlx_migrations";

/// The migrations of `migrations/`, embedded at build time (`build.rs` reruns on a change).
pub(crate) fn embedded() -> Migrator {
    sqlx::migrate!()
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

/// Whether `_sqlx_migrations` exists.
pub(crate) async fn has_table(conn: &mut PgConnection) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>("SELECT to_regclass($1) IS NOT NULL")
        .bind(TABLE)
        .fetch_one(conn)
        .await
}

/// Every row of `_sqlx_migrations`, by version.
pub(crate) async fn applied(conn: &mut PgConnection) -> Result<Vec<Applied>, sqlx::Error> {
    let rows: Vec<(i64, bool, Vec<u8>)> = sqlx::query_as(
        "SELECT version, success, checksum FROM public._sqlx_migrations ORDER BY version",
    )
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

/// Whether the database behind `pool` holds every migration this binary embeds, applied to its
/// end and unchanged; it reads `_sqlx_migrations` and changes nothing.
///
/// # Errors
/// `NotMigrated` without `_sqlx_migrations`, `NotApplied` or `Changed` for the first embedded
/// migration that is not there as embedded, `Unreadable` when the table cannot be read.
pub async fn check_schema(pool: &PgPool) -> Result<(), SchemaError> {
    let mut conn = pool.acquire().await.map_err(SchemaError::Unreadable)?;
    if !has_table(&mut conn)
        .await
        .map_err(SchemaError::Unreadable)?
    {
        return Err(SchemaError::NotMigrated);
    }
    let rows = applied(&mut conn).await.map_err(SchemaError::Unreadable)?;
    match first_mismatch(&versions(&embedded()), &rows) {
        None => Ok(()),
        Some(Mismatch::NotApplied(v)) => Err(SchemaError::NotApplied(v)),
        Some(Mismatch::Changed(v)) => Err(SchemaError::Changed(v)),
    }
}

#[cfg(test)]
#[path = "schema_tests.rs"]
mod tests;
