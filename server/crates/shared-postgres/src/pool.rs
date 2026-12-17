//! The runtime role's pool (AGENTS.md, "Migrations"): at most
//! `max_connections` connections, a request waiting at most `acquire_timeout` for one, and one
//! connection made at once so a database that cannot be reached or refuses the login stops the
//! start.

use std::str::FromStr;
use std::time::Duration;

use sqlx::PgPool;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};

use crate::ConnectError;

/// Per-connection Postgres timeouts so a stuck query, lock wait or abandoned transaction fails
/// cleanly rather than exhausting the pool.
const STATEMENT_TIMEOUT_MS: &str = "5000";
const LOCK_TIMEOUT_MS: &str = "3000";
const IDLE_IN_TX_TIMEOUT_MS: &str = "15000";

/// The pool of the runtime role at `url`, with one connection made and checked.
///
/// # Errors
/// `Url` when `url` is not a Postgres URL, `Unreachable` when no connection can be made.
pub async fn connect(
    url: &str,
    max_connections: u32,
    acquire_timeout: Duration,
) -> Result<PgPool, ConnectError> {
    let options = PgConnectOptions::from_str(url)
        .map_err(ConnectError::Url)?
        .options([
            ("statement_timeout", STATEMENT_TIMEOUT_MS),
            ("lock_timeout", LOCK_TIMEOUT_MS),
            ("idle_in_transaction_session_timeout", IDLE_IN_TX_TIMEOUT_MS),
        ]);
    PgPoolOptions::new()
        .max_connections(max_connections)
        .acquire_timeout(acquire_timeout)
        .connect_with(options)
        .await
        .map_err(ConnectError::Unreachable)
}
