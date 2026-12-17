//! A session's lease in Postgres: serialized in-process by a per-session async lock so concurrent
//! refreshes never pile up on the pool, with no database connection held across the upstream HTTP
//! exchange; the rotated token is written in a short update before the lock is released.

use crate::row::{CALL_BUDGET, down};
use session_application::{Lease, StoreCall, StoreDown};
use sqlx::PgPool;
use std::future::ready;
use tokio::sync::OwnedMutexGuard;

/// The lease on one session's refresh token.
pub(crate) struct PgLease {
    pub(crate) pool: PgPool,
    pub(crate) id: String,
    pub(crate) sealed: Vec<u8>,
    pub(crate) guard: OwnedMutexGuard<()>,
}

impl Lease for PgLease {
    fn sealed(&self) -> &[u8] {
        &self.sealed
    }

    fn commit(self: Box<Self>, sealed: Vec<u8>) -> StoreCall<'static, ()> {
        let PgLease {
            pool, id, guard, ..
        } = *self;
        Box::pin(within(async move {
            let written = sqlx::query("UPDATE session.sessions SET sealed = $2 WHERE id = $1")
                .bind(&id)
                .bind(sealed)
                .execute(&pool)
                .await
                .map(drop)
                .map_err(down);
            drop(guard);
            written
        }))
    }

    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        let PgLease { guard, .. } = *self;
        drop(guard);
        Box::pin(ready(Ok(())))
    }
}

/// `call` bounded by the call budget.
async fn within(call: impl Future<Output = Result<(), StoreDown>>) -> Result<(), StoreDown> {
    tokio::time::timeout(CALL_BUDGET, call)
        .await
        .unwrap_or(Err(StoreDown))
}
