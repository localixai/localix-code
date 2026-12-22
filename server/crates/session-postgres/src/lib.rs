//! The session service's store in Postgres (docs/SESSION.md, "Configuration"; AGENTS.md,
//! "Migrations"): its migrations in schema `session` of Localix Code's database `code`, with their
//! own table of applied ones and their own lock, run by `code-server migrate` and checked at
//! start; the `SessionStore` on the runtime role `code_session`; a session's lease held by a
//! conditional update of its row (`lease.rs`), so one refresh runs at a time across processes. Every failure of the
//! database is `StoreDown`, its cause in the log; every call is bounded in time.

mod ended;
mod lease;
mod row;
mod schema;
mod store;

pub use schema::{check_schema, migrate};
pub use shared_postgres::{ConnectError, MigrationError, SchemaError, connect};
pub use store::PgStore;
