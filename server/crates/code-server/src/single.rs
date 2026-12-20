//! One process per database (AGENTS.md, "One process"): what the process keeps in memory (the
//! machines' links, the streams, the pages' tickets, the tokens it holds) is the whole truth only
//! while no other process serves the same database. At start the process takes a session-level
//! advisory lock on a connection of its own and holds it while it serves; a second process finds
//! the lock taken and stops before it listens. The Deployment replaces the process with
//! `strategy: Recreate`, so the new one starts once the old one is gone.
//!
//! The lock lives as long as its connection. The connection listens on a channel nobody notifies,
//! so the one wait on it ends exactly when the connection does: the lock is gone then, and the
//! process drains and stops with an error rather than serve beside a process that took it since.

use sqlx::PgPool;
use sqlx::postgres::PgListener;
use std::fmt;

/// The lock's key: "`llx_one`" in ASCII.
const LOCK: i64 = 0x006c_6c78_5f6f_6e65;
/// A channel nobody notifies: listening on it makes the connection's end an event.
const CHANNEL: &str = "code_server_one_process";

/// The lock, held by its connection.
pub(crate) struct Held(PgListener);

/// Another process holds the lock.
#[derive(Debug)]
pub(crate) struct Taken;

impl fmt::Display for Taken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("another code-server serves this database (its one-process lock is held)")
    }
}

impl std::error::Error for Taken {}

/// The lock was lost with its connection.
#[derive(Debug)]
pub(crate) struct Lost;

impl fmt::Display for Lost {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("the connection holding the one-process lock ended")
    }
}

impl std::error::Error for Lost {}

/// Takes the lock on a connection of `pool`'s own, or says another process holds it.
///
/// # Errors
/// `Taken` when another process holds it; the database's error when it cannot be asked.
pub(crate) async fn take(pool: &PgPool) -> Result<Held, Box<dyn std::error::Error>> {
    let mut listener = PgListener::connect_with(pool).await?;
    // A connection that ends is not replaced: a new one would not hold the lock.
    listener.eager_reconnect(false);
    listener.ignore_pool_close_event(true);
    let taken: bool = sqlx::query_scalar("SELECT pg_try_advisory_lock($1)")
        .bind(LOCK)
        .fetch_one(&mut listener)
        .await?;
    if !taken {
        return Err(Box::new(Taken));
    }
    listener.listen(CHANNEL).await?;
    Ok(Held(listener))
}

impl Held {
    /// Waits until the connection holding the lock ends.
    pub(crate) async fn lost(mut self) -> Lost {
        loop {
            match self.0.try_recv().await {
                Ok(Some(_notified)) => {}
                Ok(None) | Err(_) => return Lost,
            }
        }
    }
}
