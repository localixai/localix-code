//! Why the store could not be opened, migrated or trusted. The caller is the composition root,
//! which reports the error with its causes and refuses to start or exits non-zero (LS-ERR-2).

use std::fmt;

/// Why `connect` gave no pool.
#[derive(Debug)]
pub enum ConnectError {
    /// The URL is not a Postgres connection URL.
    Url(sqlx::Error),
    /// The database could not be reached, or refused the login.
    Unreachable(sqlx::Error),
}

/// Why `migrate` did not bring the database to head.
#[derive(Debug)]
pub enum MigrationError {
    /// The owner's URL is not a Postgres connection URL.
    Url(sqlx::Error),
    /// The database could not be reached, or refused the login.
    Unreachable(sqlx::Error),
    /// Another `migrate` is running on this database; this one applied nothing.
    Busy,
    /// The applied migration `version` differs from the embedded file; nothing was applied.
    Changed(i64),
    /// A query of the runner failed.
    Database(sqlx::Error),
    /// A migration failed, or the table of applied migrations holds a failed one.
    Apply(sqlx::migrate::MigrateError),
}

/// Why the schema is not one this binary may serve.
#[derive(Debug)]
pub enum SchemaError {
    /// The table of applied migrations could not be read.
    Unreadable(sqlx::Error),
    /// The database has no table of applied migrations: it was never migrated.
    NotMigrated,
    /// The embedded migration `version` has no successful row.
    NotApplied(i64),
    /// The row of the embedded migration `version` carries another checksum.
    Changed(i64),
}

impl fmt::Display for ConnectError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Url(_) => f.write_str("the database URL is not a postgres:// URL"),
            Self::Unreachable(_) => f.write_str("the database cannot be reached"),
        }
    }
}

impl fmt::Display for MigrationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Url(_) => f.write_str("the owner's database URL is not a postgres:// URL"),
            Self::Unreachable(_) => f.write_str("the database cannot be reached"),
            Self::Busy => {
                f.write_str("another migrate is running on this database; nothing applied")
            }
            Self::Changed(v) => write!(
                f,
                "applied migration {v} differs from the embedded file; nothing applied"
            ),
            Self::Database(_) => f.write_str("the migration runner's query failed"),
            Self::Apply(_) => f.write_str("a migration failed"),
        }
    }
}

impl fmt::Display for SchemaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unreadable(_) => f.write_str("the table of applied migrations cannot be read"),
            Self::NotMigrated => f.write_str("the database was never migrated: run migrate"),
            Self::NotApplied(v) => write!(f, "migration {v} is not applied: run migrate"),
            Self::Changed(v) => write!(
                f,
                "applied migration {v} differs from the one this binary embeds"
            ),
        }
    }
}

impl std::error::Error for ConnectError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Url(e) | Self::Unreachable(e) => Some(e),
        }
    }
}

impl std::error::Error for MigrationError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Url(e) | Self::Unreachable(e) | Self::Database(e) => Some(e),
            Self::Apply(e) => Some(e),
            Self::Busy | Self::Changed(_) => None,
        }
    }
}

impl std::error::Error for SchemaError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Unreadable(e) => Some(e),
            Self::NotMigrated | Self::NotApplied(_) | Self::Changed(_) => None,
        }
    }
}
