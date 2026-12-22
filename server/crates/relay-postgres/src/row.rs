//! What the store's calls share: every database failure as `StoreDown` with its cause logged as an
//! error (the database failing is the operator's to hear of, Sentry included), and every call
//! bounded in time, so a database that hangs answers like one that refuses.

use relay_application::{StoreCall, StoreDown};
use sqlx::PgPool;
use std::future::Future;
use std::time::Duration;

/// What a call may take beyond waiting for a connection, before the store counts as down.
const CALL_BUDGET: Duration = Duration::from_secs(5);

// On a live connection the database ends a statement before its call is given up, so a slow write is
// rarely made after the log was read back for it. A connection lost or a commit held up is not
// bounded by it: `relay_application` (`trust/settle.rs`) follows a write that comes later still.
const _: () = assert!(shared_postgres::STATEMENT_TIMEOUT.as_millis() < CALL_BUDGET.as_millis());

/// `call` as a store answer that gives `StoreDown` once it has taken longer than the pool's
/// connection wait plus `CALL_BUDGET`.
pub(crate) fn bounded<'a, T: Send + 'a>(
    pool: &PgPool,
    call: impl Future<Output = Result<T, StoreDown>> + Send + 'a,
) -> StoreCall<'a, T> {
    let limit = pool
        .options()
        .get_acquire_timeout()
        .saturating_add(CALL_BUDGET);
    Box::pin(async move {
        tokio::time::timeout(limit, call).await.unwrap_or_else(|_| {
            tracing::error!(
                ?limit,
                "a store call took too long; answered as unavailable"
            );
            Err(StoreDown)
        })
    })
}

/// Any failure of the database: the store cannot answer now. The cause goes to the log, since the
/// answer carries none.
#[expect(
    clippy::needless_pass_by_value,
    reason = "`map_err` hands the error by value; it is logged, then dropped"
)]
pub(crate) fn down(error: sqlx::Error) -> StoreDown {
    tracing::error!(%error, "the store failed; answered as unavailable");
    StoreDown
}
