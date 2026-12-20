//! A session's cross-process refresh lease in Postgres: acquired by an atomic conditional
//! `UPDATE ... RETURNING` (setting `lease_owner`, `lease_until`, and incrementing `lease_epoch`)
//! with no database transaction or connection held across the upstream HTTP call. Every write
//! under the lease (commit, forget, release) is fenced with `(lease_owner, lease_epoch)`, so a
//! worker whose lease another took over writes nothing and ends nothing.

use crate::ended;
use crate::row::{CALL_BUDGET, down};
use session_application::{Lease, Revoked, Settled, StoreCall, StoreDown};
use sqlx::PgPool;
use tokio::sync::OwnedMutexGuard;

/// The fenced lease on one session's refresh token.
pub(crate) struct PgLease {
    pub(crate) pool: PgPool,
    pub(crate) id: String,
    pub(crate) owner: String,
    pub(crate) epoch: i64,
    pub(crate) sealed: Vec<u8>,
    pub(crate) guard: OwnedMutexGuard<()>,
}

impl Lease for PgLease {
    fn sealed(&self) -> &[u8] {
        &self.sealed
    }

    fn commit(
        self: Box<Self>,
        sealed: Vec<u8>,
        grant: Option<[u8; 32]>,
    ) -> StoreCall<'static, Settled> {
        let PgLease {
            pool,
            id,
            owner,
            epoch,
            guard,
            ..
        } = *self;
        Box::pin(within(async move {
            let done = sqlx::query(
                "UPDATE session.sessions \
                 SET sealed = $2, grant_digest = COALESCE($5, grant_digest), \
                     lease_owner = NULL, lease_until = NULL \
                 WHERE id = $1 AND lease_owner = $3 AND lease_epoch = $4",
            )
            .bind(&id)
            .bind(sealed)
            .bind(&owner)
            .bind(epoch)
            .bind(grant.as_ref().map(<[u8; 32]>::as_slice))
            .execute(&pool)
            .await
            .map_err(down)?;
            if done.rows_affected() == 0 {
                return Err(StoreDown);
            }
            Ok(Box::new(guard) as Settled)
        }))
    }

    fn forget(self: Box<Self>) -> StoreCall<'static, Option<Revoked>> {
        let PgLease {
            pool,
            id,
            owner,
            epoch,
            guard,
            ..
        } = *self;
        Box::pin(within(async move {
            let ended = ended::end_leased(&pool, (&id, &owner, epoch)).await;
            drop(guard);
            ended
        }))
    }

    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        let PgLease {
            pool,
            id,
            owner,
            epoch,
            guard,
            ..
        } = *self;
        Box::pin(within(async move {
            let result = sqlx::query(
                "UPDATE session.sessions \
                 SET lease_owner = NULL, lease_until = NULL \
                 WHERE id = $1 AND lease_owner = $2 AND lease_epoch = $3",
            )
            .bind(&id)
            .bind(&owner)
            .bind(epoch)
            .execute(&pool)
            .await
            .map(drop)
            .map_err(down);
            drop(guard);
            result
        }))
    }
}

/// `call` bounded by the call budget.
async fn within<T>(call: impl Future<Output = Result<T, StoreDown>>) -> Result<T, StoreDown> {
    tokio::time::timeout(CALL_BUDGET, call)
        .await
        .unwrap_or(Err(StoreDown))
}
