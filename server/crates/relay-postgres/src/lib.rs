//! The relay's trust logs in Postgres (AGENTS.md, "Migrations"; docs/RELAY.md, "Configuration"):
//! the migrations of database `code` embedded from `migrations/` and the runner `relay-server
//! migrate` calls with the owner's URL, the runtime role's pool, the check at start that the
//! schema is the one this binary was built for, and the `TrustStore`. Every failure of the
//! database is `StoreDown`, with its cause in the log; every call is bounded in time.

mod error;
mod migrate;
mod pool;
mod row;
mod schema;
mod trust;

pub use error::{ConnectError, MigrationError, SchemaError};
pub use migrate::migrate;
pub use pool::connect;
pub use schema::check_schema;
pub use trust::PgTrust;
