//! The store of flows and sessions `[store]` names (docs/SESSION.md, "Configuration"): in
//! memory, or in Postgres through the runtime role's URL, with the pool's bounds and the schema
//! checked before anything is served. Serving never migrates: `session-server migrate` takes the
//! database to head with the owner's URL, and a schema this binary was not built for stops the
//! start.

use crate::config::{StoreConfig, StoreKind};
use session_application::SessionStore;
use session_memory::MemoryStore;
use session_postgres::PgStore;
use std::fmt;
use std::sync::Arc;
use std::time::Duration;

/// The runtime role's connection URL.
pub(crate) const DATABASE_URL_VAR: &str = "SESSION_SERVER_DATABASE_URL";
/// The owner's connection URL, for `migrate` alone.
pub(crate) const OWNER_URL_VAR: &str = "SESSION_SERVER_DATABASE_OWNER_URL";
/// The pool's size when `store.max_connections` is absent.
const MAX_CONNECTIONS: u32 = 10;
/// Seconds a request waits for a connection when `store.acquire_timeout` is absent.
const ACQUIRE_TIMEOUT: u64 = 5;

/// A database URL the run needs is not set.
#[derive(Debug)]
pub(crate) enum NoDatabaseUrl {
    /// `SESSION_SERVER_DATABASE_URL`, while the store is Postgres.
    Runtime,
    /// `SESSION_SERVER_DATABASE_OWNER_URL`, for `migrate`.
    Owner,
}

impl fmt::Display for NoDatabaseUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Runtime => write!(f, "store.kind = \"postgres\" needs {DATABASE_URL_VAR}"),
            Self::Owner => write!(f, "migrate needs {OWNER_URL_VAR}"),
        }
    }
}

impl std::error::Error for NoDatabaseUrl {}

/// The store of `store`; `database_url` is read only for Postgres.
pub(crate) async fn open(
    store: &StoreConfig,
    database_url: impl FnOnce() -> Option<String>,
) -> Result<Arc<dyn SessionStore>, Box<dyn std::error::Error>> {
    match store.kind {
        StoreKind::Memory => Ok(Arc::new(MemoryStore::default())),
        StoreKind::Postgres => {
            let url = database_url().ok_or(NoDatabaseUrl::Runtime)?;
            let max = store.max_connections.unwrap_or(MAX_CONNECTIONS).max(1);
            let wait = Duration::from_secs(store.acquire_timeout.unwrap_or(ACQUIRE_TIMEOUT));
            let pool = session_postgres::connect(&url, max, wait).await?;
            session_postgres::check_schema(&pool).await?;
            Ok(Arc::new(PgStore::new(pool)))
        }
    }
}

/// Brings the database of `owner_url` to head (`session-server migrate`).
pub(crate) async fn migrate(
    owner_url: impl FnOnce() -> Option<String>,
) -> Result<(), Box<dyn std::error::Error>> {
    let url = owner_url().ok_or(NoDatabaseUrl::Owner)?;
    session_postgres::migrate(&url).await?;
    Ok(())
}
