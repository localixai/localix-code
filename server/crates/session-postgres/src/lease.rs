//! A session's lease in Postgres: its row locked `FOR UPDATE` in a transaction, which another
//! request's lease waits for, in this process or another; the rotated token written and the
//! transaction committed, or the transaction rolled back, as the lease goes.

use crate::row::{CALL_BUDGET, down};
use session_application::{Lease, StoreCall, StoreDown};
use sqlx::{Postgres, Transaction};

/// The lease on one session's row.
pub(crate) struct PgLease {
    pub(crate) tx: Transaction<'static, Postgres>,
    pub(crate) id: String,
    pub(crate) sealed: Vec<u8>,
}

impl Lease for PgLease {
    fn sealed(&self) -> &[u8] {
        &self.sealed
    }

    fn commit(self: Box<Self>, sealed: Vec<u8>) -> StoreCall<'static, ()> {
        let PgLease { mut tx, id, .. } = *self;
        Box::pin(within(async move {
            sqlx::query("UPDATE session.sessions SET sealed = $2 WHERE id = $1")
                .bind(&id)
                .bind(sealed)
                .execute(&mut *tx)
                .await
                .map_err(down)?;
            tx.commit().await.map_err(down)
        }))
    }

    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        let PgLease { tx, .. } = *self;
        Box::pin(within(async move { tx.rollback().await.map_err(down) }))
    }
}

/// `call` bounded by the call budget; past it the transaction is dropped, which rolls it back.
async fn within(call: impl Future<Output = Result<(), StoreDown>>) -> Result<(), StoreDown> {
    tokio::time::timeout(CALL_BUDGET, call)
        .await
        .unwrap_or(Err(StoreDown))
}
