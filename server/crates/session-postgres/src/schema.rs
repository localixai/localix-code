//! The session service's migrations: the files of `migrations/` embedded at build time, their
//! table `session._sqlx_migrations` (the schema made by the runner), and the advisory lock of this
//! context's runner, apart from the relay's.

use shared_postgres::{MigrationError, Migrations, SchemaError};
use sqlx::PgPool;
use sqlx::migrate::Migrator;

/// The advisory lock only the session service's `migrate` takes ("`llx_sess`" in ASCII).
const LOCK_KEY: i64 = 0x6c6c_785f_7365_7373;

/// The migrations of `migrations/`, embedded, set to their own table in schema `session`.
pub(crate) fn embedded() -> Migrator {
    let mut migrator = sqlx::migrate!();
    migrator.dangerous_set_table_name("session._sqlx_migrations");
    migrator.create_schema("session");
    migrator
}

fn session() -> Migrations {
    Migrations {
        migrator: embedded(),
        table: "session._sqlx_migrations",
        lock_key: LOCK_KEY,
    }
}

/// Brings the database at `owner_url` to the session service's head (`session-server migrate`).
///
/// # Errors
/// As `shared_postgres::migrate`.
pub async fn migrate(owner_url: &str) -> Result<(), MigrationError> {
    shared_postgres::migrate(owner_url, session()).await
}

/// Whether the database behind `pool` holds every migration this binary embeds, unchanged.
///
/// # Errors
/// As `shared_postgres::check_schema`.
pub async fn check_schema(pool: &PgPool) -> Result<(), SchemaError> {
    shared_postgres::check_schema(pool, &session()).await
}

#[cfg(test)]
#[path = "schema_tests.rs"]
mod tests;
