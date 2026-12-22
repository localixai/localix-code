//! The account's computers in Postgres (`relay.computers`): a row read into the domain's
//! `Computer` and written back whole, `INSERT … ON CONFLICT … DO UPDATE` over its place, and the
//! rows giving way to a new one, when any do, deleted in the same transaction. `seen` and `remote`
//! change on their row alone.

use crate::enroll::bigint;
use crate::row::down;
use relay_application::StoreDown;
use relay_domain::{Admission, Computer, DeviceId, Platform, Sub};
use sqlx::postgres::PgRow;
use sqlx::{PgConnection, PgPool, Row as _};

/// The columns a computer is read from, in `computer_of`'s order.
const COLUMNS: &str =
    "device, name, hostname, version, platform, admission, remote, seen, grant_id";

/// The computer of a row of `COLUMNS`; a row the schema's checks should have refused is a store
/// that cannot answer.
fn computer_of(row: &PgRow) -> Result<Computer, StoreDown> {
    let text = |name: &str| row.try_get::<String, _>(name).map_err(down);
    let platform = match row.try_get::<Option<String>, _>("platform").map_err(down)? {
        Some(word) => Some(Platform::parse(&word).ok_or(StoreDown)?),
        None => None,
    };
    let seen: i64 = row.try_get("seen").map_err(down)?;
    Ok(Computer {
        device: DeviceId::parse(&text("device")?).ok_or(StoreDown)?,
        name: text("name")?,
        hostname: text("hostname")?,
        version: text("version")?,
        platform,
        admission: Admission::parse(&text("admission")?).ok_or(StoreDown)?,
        remote: row.try_get("remote").map_err(down)?,
        seen: u64::try_from(seen).map_err(|_negative| StoreDown)?,
        grant: row.try_get("grant_id").map_err(down)?,
    })
}

/// The computers of `account`.
pub(crate) async fn computers(pool: &PgPool, account: &Sub) -> Result<Vec<Computer>, StoreDown> {
    let sql = format!("SELECT {COLUMNS} FROM relay.computers WHERE account = $1");
    let rows = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(account.as_str())
        .fetch_all(pool)
        .await
        .map_err(down)?;
    rows.iter().map(computer_of).collect()
}

/// Writes `c` of `account` over its row and deletes the rows of `giving_way`, in one transaction;
/// with none giving way, as when a machine comes back, the write is one statement and takes none.
pub(crate) async fn put(
    pool: &PgPool,
    account: &Sub,
    c: &Computer,
    giving_way: &[DeviceId],
) -> Result<(), StoreDown> {
    if giving_way.is_empty() {
        let mut conn = pool.acquire().await.map_err(down)?;
        return upsert(&mut conn, account, c).await;
    }
    let mut tx = pool.begin().await.map_err(down)?;
    let gone: Vec<&str> = giving_way.iter().map(DeviceId::as_str).collect();
    sqlx::query("DELETE FROM relay.computers WHERE account = $1 AND device = ANY($2)")
        .bind(account.as_str())
        .bind(&gone)
        .execute(&mut *tx)
        .await
        .map_err(down)?;
    upsert(&mut tx, account, c).await?;
    tx.commit().await.map_err(down)
}

async fn upsert(conn: &mut PgConnection, account: &Sub, c: &Computer) -> Result<(), StoreDown> {
    let sql = format!(
        "INSERT INTO relay.computers (account, {COLUMNS}) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
         ON CONFLICT ON CONSTRAINT computers_pkey DO UPDATE SET \
         name = EXCLUDED.name, hostname = EXCLUDED.hostname, version = EXCLUDED.version, \
         platform = EXCLUDED.platform, admission = EXCLUDED.admission, \
         remote = EXCLUDED.remote, seen = EXCLUDED.seen, grant_id = EXCLUDED.grant_id"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(account.as_str())
        .bind(c.device.as_str())
        .bind(&c.name)
        .bind(&c.hostname)
        .bind(&c.version)
        .bind(c.platform.map(Platform::label))
        .bind(c.admission.label())
        .bind(c.remote)
        .bind(bigint(c.seen)?)
        .bind(c.grant.as_deref())
        .execute(conn)
        .await
        .map_err(down)?;
    Ok(())
}

/// Sets `seen` of `device`'s row of `account`.
pub(crate) async fn seen(
    pool: &PgPool,
    account: &Sub,
    device: &DeviceId,
    seen: u64,
) -> Result<(), StoreDown> {
    sqlx::query("UPDATE relay.computers SET seen = $3 WHERE account = $1 AND device = $2")
        .bind(account.as_str())
        .bind(device.as_str())
        .bind(bigint(seen)?)
        .execute(pool)
        .await
        .map_err(down)?;
    Ok(())
}

/// Sets `remote` of `device`'s row of `account`; whether it has one.
pub(crate) async fn remote(
    pool: &PgPool,
    account: &Sub,
    device: &DeviceId,
    remote: bool,
) -> Result<bool, StoreDown> {
    let changed =
        sqlx::query("UPDATE relay.computers SET remote = $3 WHERE account = $1 AND device = $2")
            .bind(account.as_str())
            .bind(device.as_str())
            .bind(remote)
            .execute(pool)
            .await
            .map_err(down)?;
    Ok(changed.rows_affected() == 1)
}

/// Deletes `device`'s row of `account`.
pub(crate) async fn remove(
    pool: &PgPool,
    account: &Sub,
    device: &DeviceId,
) -> Result<(), StoreDown> {
    sqlx::query("DELETE FROM relay.computers WHERE account = $1 AND device = $2")
        .bind(account.as_str())
        .bind(device.as_str())
        .execute(pool)
        .await
        .map_err(down)?;
    Ok(())
}
