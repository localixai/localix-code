//! What the store's calls share: every database failure as `StoreDown` with its cause logged,
//! every call bounded in time, and a session's row read into the domain's `Session`.

use session_application::{StoreCall, StoreDown};
use session_domain::{Account, Profile, Session, SessionId, Sid, Sub, Timestamp};
use sqlx::PgPool;
use std::future::Future;
use std::time::Duration;

/// What a call may take beyond waiting for a connection, before the store counts as down.
pub(crate) const CALL_BUDGET: Duration = Duration::from_secs(5);
/// What taking a lease may take: it waits for another request's refresh at the issuer.
pub(crate) const LEASE_BUDGET: Duration = Duration::from_secs(30);

/// `call` as a store answer that gives `StoreDown` once it took longer than the pool's
/// connection wait plus `budget`.
pub(crate) fn bounded<'a, T: Send + 'a>(
    pool: &PgPool,
    budget: Duration,
    call: impl Future<Output = Result<T, StoreDown>> + Send + 'a,
) -> StoreCall<'a, T> {
    let limit = pool.options().get_acquire_timeout().saturating_add(budget);
    Box::pin(async move {
        tokio::time::timeout(limit, call)
            .await
            .unwrap_or_else(|_elapsed| {
                tracing::error!(
                    ?limit,
                    "a store call took too long; answered as unavailable"
                );
                Err(StoreDown)
            })
    })
}

/// Any failure of the database: the store cannot answer now.
#[expect(
    clippy::needless_pass_by_value,
    reason = "`map_err` hands the error by value; it is logged, then dropped"
)]
pub(crate) fn down(error: sqlx::Error) -> StoreDown {
    tracing::error!(%error, "the store failed; answered as unavailable");
    StoreDown
}

/// The columns of a session, in the order `SESSION_COLUMNS` names them.
pub(crate) type SessionRow = (
    String,
    String,
    String,
    String,
    Vec<u8>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    i64,
    i64,
    i64,
);

/// The columns a session is read from.
pub(crate) const SESSION_COLUMNS: &str =
    "id, issuer, sub, sid, sealed, name, email, login, picture, began, used, profiled";

/// A time as stored; a negative one was never written and reads as the epoch.
fn time(secs: i64) -> Timestamp {
    Timestamp::from_secs(u64::try_from(secs).unwrap_or_default())
}

/// A time to store; past `i64::MAX` it is stored as that.
pub(crate) fn stored(at: Timestamp) -> i64 {
    i64::try_from(at.secs()).unwrap_or(i64::MAX)
}

/// The session of `row`.
pub(crate) fn session(row: SessionRow) -> Session {
    let (id, issuer, sub, sid, sealed, name, email, login, picture, began, used, profiled) = row;
    Session {
        id: SessionId::restore(id),
        account: Account {
            issuer,
            sub: Sub::new(sub),
        },
        sid: Sid::new(sid),
        sealed,
        profile: Profile {
            name,
            email,
            login,
            picture,
        },
        began: time(began),
        used: time(used),
        profiled: time(profiled),
    }
}
