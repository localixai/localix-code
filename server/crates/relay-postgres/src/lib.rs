//! The relay's trust logs in Postgres (AGENTS.md, "Migrations"; docs/RELAY.md, "Configuration"):
//! the migrations of database `code` embedded from `migrations/`, run by `relay-server migrate`
//! with the owner's URL and checked at start by `shared-postgres`'s runner, the runtime role's
//! pool, and the `TrustStore`: the trust logs, the enrollments and the account's computers. Every failure of the
//! database is `StoreDown`, with its cause in the log; every call is bounded in time.

mod computers;
mod enroll;
mod row;
mod schema;
mod trust;

pub use schema::{check_schema, migrate};
pub use shared_postgres::{ConnectError, MigrationError, SchemaError, connect};
pub use trust::PgTrust;
