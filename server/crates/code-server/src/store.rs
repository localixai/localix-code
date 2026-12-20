//! Store wiring for `code-server`: keeps two separate runtime roles and `PgPool`s (`code_app`
//! for schema `relay`, `code_session` for schema `session`) so neither context accidentally gains
//! DML rights on the other's tables. Serving never migrates; `code-server migrate` brings both
//! schemas to head using `CODE_SERVER_DATABASE_OWNER_URL`. On Postgres the process first takes the
//! database's one-process lock (`single.rs`), so a second server on the same database stops at start.

use crate::config::{StoreConfig, StoreKind};
use crate::single::{self, Held};
use relay_application::TrustStore;
use relay_memory::MemoryTrust;
use relay_postgres::PgTrust;
use session_application::SessionStore;
use session_memory::MemoryStore;
use session_postgres::PgStore;
use std::fmt;
use std::sync::Arc;
use std::time::Duration;

/// Runtime role URL for the relay's tables (`code_app`).
pub(crate) const RELAY_DATABASE_URL_VAR: &str = "RELAY_SERVER_DATABASE_URL";
/// Runtime role URL for the session tables (`code_session`).
pub(crate) const SESSION_DATABASE_URL_VAR: &str = "SESSION_SERVER_DATABASE_URL";
/// Owner URL used solely by `code-server migrate` (`code_owner`).
pub(crate) const OWNER_URL_VAR: &str = "CODE_SERVER_DATABASE_OWNER_URL";

const DEFAULT_MAX_CONNECTIONS: u32 = 10;
const DEFAULT_ACQUIRE_TIMEOUT: u64 = 5;

/// Opened stores for both contexts.
pub(crate) struct Stores {
    pub(crate) trust: Arc<dyn TrustStore>,
    pub(crate) sessions: Arc<dyn SessionStore>,
    /// On Postgres, the database's one-process lock, held while the process serves.
    pub(crate) held: Option<Held>,
}

/// Missing required database URL environment variable.
#[derive(Debug)]
pub(crate) struct MissingUrl(&'static str);

impl fmt::Display for MissingUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} is not set", self.0)
    }
}

impl std::error::Error for MissingUrl {}

/// Opens memory or Postgres stores according to `config`.
pub(crate) async fn open(
    config: &StoreConfig,
    env: impl Fn(&str) -> Option<String>,
) -> Result<Stores, Box<dyn std::error::Error>> {
    match config.kind {
        StoreKind::Memory => Ok(Stores {
            trust: Arc::new(MemoryTrust::default()),
            sessions: Arc::new(MemoryStore::default()),
            held: None,
        }),
        StoreKind::Postgres => {
            let relay_url =
                env(RELAY_DATABASE_URL_VAR).ok_or(MissingUrl(RELAY_DATABASE_URL_VAR))?;
            let session_url =
                env(SESSION_DATABASE_URL_VAR).ok_or(MissingUrl(SESSION_DATABASE_URL_VAR))?;
            let wait =
                Duration::from_secs(config.acquire_timeout.unwrap_or(DEFAULT_ACQUIRE_TIMEOUT));
            let relay_max = config
                .relay_max_connections
                .unwrap_or(DEFAULT_MAX_CONNECTIONS)
                .max(1);
            let session_max = config
                .session_max_connections
                .unwrap_or(DEFAULT_MAX_CONNECTIONS)
                .max(1);
            let relay_pool = relay_postgres::connect(&relay_url, relay_max, wait).await?;
            relay_postgres::check_schema(&relay_pool).await?;
            let held = single::take(&relay_pool).await?;
            let session_pool = session_postgres::connect(&session_url, session_max, wait).await?;
            session_postgres::check_schema(&session_pool).await?;
            Ok(Stores {
                trust: Arc::new(PgTrust::new(relay_pool)),
                sessions: Arc::new(PgStore::new(session_pool)),
                held: Some(held),
            })
        }
    }
}

/// Brings both `relay` and `session` schemas to head under their own advisory locks.
pub(crate) async fn migrate(
    env: impl Fn(&str) -> Option<String>,
) -> Result<(), Box<dyn std::error::Error>> {
    let url = env(OWNER_URL_VAR).ok_or(MissingUrl(OWNER_URL_VAR))?;
    relay_postgres::migrate(&url).await?;
    session_postgres::migrate(&url).await?;
    Ok(())
}
