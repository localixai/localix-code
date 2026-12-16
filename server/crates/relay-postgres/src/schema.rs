//! The relay's migrations (AGENTS.md, "Migrations"): the files of `migrations/` embedded at build
//! time (`build.rs` reruns on a change), their table sqlx's default (`public._sqlx_migrations`),
//! and the advisory lock of the relay's runner. Running and checking them is `shared-postgres`'s.

use shared_postgres::{MigrationError, Migrations, SchemaError};
use sqlx::PgPool;
use sqlx::migrate::Migrator;

/// The advisory lock only the relay's `migrate` takes ("`llx_migr`" in ASCII).
const LOCK_KEY: i64 = 0x6c6c_785f_6d69_6772;

/// The migrations of `migrations/`, embedded.
pub(crate) fn embedded() -> Migrator {
    sqlx::migrate!()
}

fn relay() -> Migrations {
    Migrations {
        migrator: embedded(),
        table: "public._sqlx_migrations",
        lock_key: LOCK_KEY,
    }
}

/// Brings the database at `owner_url` to the relay's head (`relay-server migrate`).
///
/// # Errors
/// As `shared_postgres::migrate`.
pub async fn migrate(owner_url: &str) -> Result<(), MigrationError> {
    shared_postgres::migrate(owner_url, relay()).await
}

/// Whether the database behind `pool` holds every migration this binary embeds, unchanged.
///
/// # Errors
/// As `shared_postgres::check_schema`.
pub async fn check_schema(pool: &PgPool) -> Result<(), SchemaError> {
    shared_postgres::check_schema(pool, &relay()).await
}

#[cfg(test)]
#[path = "schema_tests.rs"]
mod tests;
