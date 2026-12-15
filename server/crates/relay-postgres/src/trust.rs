//! `TrustStore` in Postgres: the relay's trust logs in `relay.trust_entries`. An entry is
//! written by one `INSERT … SELECT … WHERE` that holds only when the log ends at `seq - 1` with
//! the hash the entry names (or the log is empty, for the genesis), `ON CONFLICT DO NOTHING` on
//! the place: one statement, one transaction, so of two writers racing for a `seq` one row is
//! written and the other writer sees none.

use relay_application::{Appended, Place, StoreCall, StoreDown, TrustStore};
use relay_domain::Sub;
use sqlx::PgPool;

use crate::row::{bounded, down};

/// The logs in `relay.trust_entries`.
#[derive(Clone, Debug)]
pub struct PgTrust(PgPool);

impl PgTrust {
    /// The store on `pool`.
    #[must_use]
    pub const fn new(pool: PgPool) -> Self {
        Self(pool)
    }
}

/// A number as a `bigint`; a number past it is a bug upstream, answered as a store that cannot.
fn bigint<N: TryInto<i64>>(n: N) -> Result<i64, StoreDown> {
    n.try_into().map_err(|_too_large| StoreDown)
}

impl TrustStore for PgTrust {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        let account = account.as_str().to_owned();
        bounded(&self.0, async move {
            sqlx::query_scalar(
                "SELECT entry FROM relay.trust_entries WHERE account = $1 AND seq > $2 \
                 ORDER BY seq LIMIT $3",
            )
            .bind(account)
            .bind(bigint(after)?)
            .bind(bigint(most)?)
            .fetch_all(&self.0)
            .await
            .map_err(down)
        })
    }

    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended> {
        bounded(&self.0, async move {
            let written = sqlx::query(
                "INSERT INTO relay.trust_entries (account, seq, entry, hash) \
                 SELECT $1, $2, $3, $4 \
                 WHERE ($2 = 1 AND NOT EXISTS ( \
                     SELECT 1 FROM relay.trust_entries WHERE account = $1)) \
                 OR EXISTS ( \
                     SELECT 1 FROM relay.trust_entries \
                     WHERE account = $1 AND seq = $2 - 1 AND hash = $5) \
                 ON CONFLICT ON CONSTRAINT trust_entries_pkey DO NOTHING",
            )
            .bind(account.as_str())
            .bind(bigint(at.seq)?)
            .bind(entry)
            .bind(&at.hash[..])
            .bind(&at.prev[..])
            .execute(&self.0)
            .await
            .map_err(down)?;
            Ok(if written.rows_affected() == 1 {
                Appended::Written
            } else {
                Appended::Taken
            })
        })
    }
}
