//! `TrustStore` in Postgres: the relay's trust logs in `relay.trust_entries`. An entry is
//! written by one `INSERT … SELECT … WHERE` that holds only when the log ends at `seq - 1` with
//! the hash the entry names (or the log is empty, for the genesis), `ON CONFLICT DO NOTHING` on
//! the place: one statement, so of two writers racing for a `seq` one row is written and the
//! other writer sees none. The enrollments beside the logs are `enroll.rs`'s rows; an entry and
//! the request it finishes are written in one transaction, both or neither. The account's
//! computers are `computers.rs`'s rows.

use crate::computers;
use crate::enroll::{COLUMNS, bigint, bounds_of, put, put_bounds, row_of};
use crate::row::{bounded, down};
use relay_application::{Appended, Place, StoreCall, StoreDown, TrustStore};
use relay_domain::{Bounds, Computer, DeviceId, Enrollment, Rid, Sub, Timestamp};
use sqlx::{PgConnection, PgPool};

/// The logs in `relay.trust_entries`, the enrollments in `relay.enrollments`.
#[derive(Clone, Debug)]
pub struct PgTrust(PgPool);

impl PgTrust {
    /// The store on `pool`.
    #[must_use]
    pub const fn new(pool: PgPool) -> Self {
        Self(pool)
    }
}

/// Writes `entry` at `at` of `account`'s log when it ends where `at` says; whether it did.
async fn insert(
    conn: &mut PgConnection,
    account: &Sub,
    at: Place,
    entry: &[u8],
) -> Result<bool, StoreDown> {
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
    .execute(conn)
    .await
    .map_err(down)?;
    Ok(written.rows_affected() == 1)
}

const fn appended(written: bool) -> Appended {
    if written {
        Appended::Written
    } else {
        Appended::Taken
    }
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
            let mut conn = self.0.acquire().await.map_err(down)?;
            Ok(appended(insert(&mut conn, account, at, entry).await?))
        })
    }

    fn enrollment<'a>(&'a self, rid: &'a Rid) -> StoreCall<'a, Option<(Sub, Enrollment)>> {
        bounded(&self.0, async move {
            let sql = format!("SELECT {COLUMNS} FROM relay.enrollments WHERE rid = $1");
            let row = sqlx::query(sqlx::AssertSqlSafe(sql))
                .bind(&rid[..])
                .fetch_optional(&self.0)
                .await
                .map_err(down)?;
            row.as_ref().map(row_of).transpose()
        })
    }

    fn enrollments<'a>(
        &'a self,
        account: &'a Sub,
        now: Timestamp,
    ) -> StoreCall<'a, Vec<Enrollment>> {
        bounded(&self.0, async move {
            let cutoff = bigint(now.secs())?;
            sqlx::query(
                "DELETE FROM relay.enrollments WHERE rid IN ( \
                     SELECT rid FROM relay.enrollments WHERE account = $1 AND kept_until <= $2 \
                     LIMIT 100 FOR UPDATE SKIP LOCKED)",
            )
            .bind(account.as_str())
            .bind(cutoff)
            .execute(&self.0)
            .await
            .map_err(down)?;
            let sql = format!(
                "SELECT {COLUMNS} FROM relay.enrollments WHERE account = $1 AND kept_until > $2"
            );
            let rows = sqlx::query(sqlx::AssertSqlSafe(sql))
                .bind(account.as_str())
                .bind(cutoff)
                .fetch_all(&self.0)
                .await
                .map_err(down)?;
            rows.iter().map(|r| row_of(r).map(|(_, e)| e)).collect()
        })
    }

    fn bounds<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Bounds> {
        bounded(&self.0, async move {
            let mut conn = self.0.acquire().await.map_err(down)?;
            bounds_of(&mut conn, account).await
        })
    }

    fn put_enrollment<'a>(
        &'a self,
        account: &'a Sub,
        enrollment: &'a Enrollment,
        bounds: Option<&'a Bounds>,
    ) -> StoreCall<'a, Appended> {
        bounded(&self.0, async move {
            let mut tx = self.0.begin().await.map_err(down)?;
            let mut written = put(&mut tx, account, enrollment).await?;
            if let (true, Some(b)) = (written, bounds) {
                written = put_bounds(&mut tx, account, b).await?;
            }
            if written {
                tx.commit().await.map_err(down)?;
            }
            Ok(appended(written))
        })
    }

    fn append_settled<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
        settled: &'a Enrollment,
    ) -> StoreCall<'a, Appended> {
        bounded(&self.0, async move {
            let mut tx = self.0.begin().await.map_err(down)?;
            let written = put(&mut tx, account, settled).await?
                && insert(&mut tx, account, at, entry).await?;
            if written {
                tx.commit().await.map_err(down)?;
            }
            Ok(appended(written))
        })
    }

    fn computers<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Vec<Computer>> {
        bounded(&self.0, computers::computers(&self.0, account))
    }

    fn put_computer<'a>(
        &'a self,
        account: &'a Sub,
        computer: &'a Computer,
        giving_way: &'a [DeviceId],
    ) -> StoreCall<'a, ()> {
        bounded(
            &self.0,
            computers::put(&self.0, account, computer, giving_way),
        )
    }

    fn seen_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        seen: u64,
    ) -> StoreCall<'a, ()> {
        bounded(&self.0, computers::seen(&self.0, account, device, seen))
    }

    fn remote_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        remote: bool,
    ) -> StoreCall<'a, bool> {
        bounded(&self.0, computers::remote(&self.0, account, device, remote))
    }

    fn drop_computer<'a>(&'a self, account: &'a Sub, device: &'a DeviceId) -> StoreCall<'a, ()> {
        bounded(&self.0, computers::remove(&self.0, account, device))
    }
}
