//! What both Postgres adapters of Localix Code's database `code` share (AGENTS.md, "Migrations"):
//! the runner `migrate` with the owner's URL, which takes an advisory lock of its own and never
//! waits for it; the check at start that every migration a binary embeds is applied unchanged; the
//! runtime role's pool; and why any of them failed. The relay and the session service each embed
//! their own migrations and keep their own table of applied ones (`Migrations`).

mod error;
mod migrate;
mod pool;
mod schema;

pub use error::{ConnectError, MigrationError, SchemaError};
pub use migrate::migrate;
pub use pool::{STATEMENT_TIMEOUT, connect};
pub use schema::{Migrations, check_schema};
