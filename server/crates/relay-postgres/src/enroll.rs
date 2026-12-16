//! The enrollments in Postgres (`relay.enrollments`, `relay.enroll_bounds`): a request read into
//! the domain's record and written back as one row, and each write a compare on the revision before
//! it: the first revision an `INSERT … ON CONFLICT DO NOTHING`, every later one an `UPDATE … WHERE
//! revision = <the one before>`, so of two writers one changes a row and the other none. A request
//! and its bounds, or an entry and the request it finishes, are written in one transaction.

use crate::row::down;
use relay_application::StoreDown;
use relay_domain::{
    Bounds, CancelReason, DeviceId, Ending, Enrollment, Rid, Stage, Sub, Timestamp,
};
use sqlx::postgres::PgRow;
use sqlx::{PgConnection, Row as _};

/// The columns a request is read from, in `row_of`'s order.
pub(crate) const COLUMNS: &str = "account, rid, requester, request, stage, accepter, accepted, \
     revealed, expires, reveal_by, declined, ending, done_seq, kept_until, revision";

/// A number as a `bigint`; one past it is a bug upstream, answered as a store that cannot.
pub(crate) fn bigint<N: TryInto<i64>>(n: N) -> Result<i64, StoreDown> {
    n.try_into().map_err(|_too_large| StoreDown)
}

fn unsigned(n: i64) -> Result<u64, StoreDown> {
    u64::try_from(n).map_err(|_negative| StoreDown)
}

fn device(text: &str) -> Result<DeviceId, StoreDown> {
    DeviceId::parse(text).ok_or(StoreDown)
}

fn stage(text: &str) -> Result<Stage, StoreDown> {
    [Stage::Waiting, Stage::Accepted, Stage::Revealed]
        .into_iter()
        .find(|s| s.label() == text)
        .ok_or(StoreDown)
}

fn ending(label: Option<&str>, seq: Option<i64>) -> Result<Option<Ending>, StoreDown> {
    match (label, seq) {
        (None, _) => Ok(None),
        (Some("done"), Some(seq)) => Ok(Some(Ending::Done(unsigned(seq)?))),
        (Some(reason), _) => CancelReason::parse(reason)
            .map(|r| Some(Ending::Cancelled(r)))
            .ok_or(StoreDown),
    }
}

/// The request of a row of `COLUMNS`, with its account.
pub(crate) fn row_of(row: &PgRow) -> Result<(Sub, Enrollment), StoreDown> {
    let get = |name: &str| row.try_get::<Option<String>, _>(name).map_err(down);
    let num = |name: &str| row.try_get::<Option<i64>, _>(name).map_err(down);
    let rid: Vec<u8> = row.try_get("rid").map_err(down)?;
    let accepted = match (get("accepter")?, get("accepted")?) {
        (Some(by), Some(frame)) => Some((device(&by)?, frame)),
        _ => None,
    };
    let declined: Vec<String> = row.try_get("declined").map_err(down)?;
    let e = Enrollment {
        rid: Rid::try_from(rid.as_slice()).map_err(|_short| StoreDown)?,
        from: device(&get("requester")?.unwrap_or_default())?,
        request: get("request")?.unwrap_or_default(),
        stage: stage(&get("stage")?.unwrap_or_default())?,
        accepted,
        revealed: get("revealed")?,
        expires: Timestamp::from_secs(unsigned(num("expires")?.unwrap_or_default())?),
        reveal_by: num("reveal_by")?
            .map(unsigned)
            .transpose()?
            .map(Timestamp::from_secs),
        declined: declined
            .iter()
            .map(|d| device(d))
            .collect::<Result<_, _>>()?,
        ending: ending(get("ending")?.as_deref(), num("done_seq")?)?,
        kept_until: Timestamp::from_secs(unsigned(num("kept_until")?.unwrap_or_default())?),
        revision: unsigned(num("revision")?.unwrap_or_default())?,
    };
    Ok((Sub::new(get("account")?.unwrap_or_default()), e))
}

/// Writes `e` of `account` over the revision before it; whether a row changed.
pub(crate) async fn put(
    conn: &mut PgConnection,
    account: &Sub,
    e: &Enrollment,
) -> Result<bool, StoreDown> {
    let sql = if e.revision == 1 {
        "INSERT INTO relay.enrollments (account, rid, requester, request, stage, accepter, \
         accepted, revealed, expires, reveal_by, declined, ending, done_seq, kept_until, revision) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) \
         ON CONFLICT ON CONSTRAINT enrollments_pkey DO NOTHING"
    } else {
        "UPDATE relay.enrollments SET requester = $3, request = $4, stage = $5, accepter = $6, \
         accepted = $7, revealed = $8, expires = $9, reveal_by = $10, declined = $11, \
         ending = $12, done_seq = $13, kept_until = $14, revision = $15 \
         WHERE rid = $2 AND account = $1 AND revision = $15 - 1"
    };
    let (label, seq) = match e.ending {
        None => (None, None),
        Some(Ending::Done(seq)) => (Some("done"), Some(bigint(seq)?)),
        Some(Ending::Cancelled(reason)) => (Some(reason.label()), None),
    };
    let declined: Vec<&str> = e.declined.iter().map(DeviceId::as_str).collect();
    let written = sqlx::query(sql)
        .bind(account.as_str())
        .bind(&e.rid[..])
        .bind(e.from.as_str())
        .bind(&e.request)
        .bind(e.stage.label())
        .bind(e.accepter().map(DeviceId::as_str))
        .bind(e.accepted.as_ref().map(|(_, frame)| frame.as_str()))
        .bind(e.revealed.as_deref())
        .bind(bigint(e.expires.secs())?)
        .bind(e.reveal_by.map(|t| bigint(t.secs())).transpose()?)
        .bind(declined)
        .bind(label)
        .bind(seq)
        .bind(bigint(e.kept_until.secs())?)
        .bind(bigint(e.revision)?)
        .execute(conn)
        .await
        .map_err(down)?;
    Ok(written.rows_affected() == 1)
}

/// The bounds of `account`, or none kept.
pub(crate) async fn bounds_of(conn: &mut PgConnection, account: &Sub) -> Result<Bounds, StoreDown> {
    let row = sqlx::query(
        "SELECT asked_at, asked_by, refused_at, blocked_until, revision \
         FROM relay.enroll_bounds WHERE account = $1",
    )
    .bind(account.as_str())
    .fetch_optional(conn)
    .await
    .map_err(down)?;
    let Some(row) = row else {
        return Ok(Bounds::default());
    };
    let at = |v: Vec<i64>| {
        v.into_iter()
            .map(|s| unsigned(s).map(Timestamp::from_secs))
            .collect::<Result<Vec<_>, _>>()
    };
    let asked_at = at(row.try_get("asked_at").map_err(down)?)?;
    let asked_by: Vec<String> = row.try_get("asked_by").map_err(down)?;
    let asked_by: Vec<DeviceId> = asked_by
        .iter()
        .map(|d| device(d))
        .collect::<Result<_, _>>()?;
    let blocked: Option<i64> = row.try_get("blocked_until").map_err(down)?;
    Ok(Bounds {
        asked: asked_at.into_iter().zip(asked_by).collect(),
        refused: at(row.try_get("refused_at").map_err(down)?)?,
        blocked_until: blocked.map(unsigned).transpose()?.map(Timestamp::from_secs),
        revision: unsigned(row.try_get("revision").map_err(down)?)?,
    })
}

/// Writes `b` of `account` over the revision before it; whether a row changed.
pub(crate) async fn put_bounds(
    conn: &mut PgConnection,
    account: &Sub,
    b: &Bounds,
) -> Result<bool, StoreDown> {
    let sql = if b.revision == 1 {
        "INSERT INTO relay.enroll_bounds (account, asked_at, asked_by, refused_at, blocked_until, \
         revision) VALUES ($1, $2, $3, $4, $5, $6) \
         ON CONFLICT ON CONSTRAINT enroll_bounds_pkey DO NOTHING"
    } else {
        "UPDATE relay.enroll_bounds SET asked_at = $2, asked_by = $3, refused_at = $4, \
         blocked_until = $5, revision = $6 WHERE account = $1 AND revision = $6 - 1"
    };
    let secs = |t: &Timestamp| bigint(t.secs());
    let asked_at: Vec<i64> = b
        .asked
        .iter()
        .map(|(t, _)| secs(t))
        .collect::<Result<_, _>>()?;
    let asked_by: Vec<&str> = b.asked.iter().map(|(_, d)| d.as_str()).collect();
    let refused: Vec<i64> = b.refused.iter().map(secs).collect::<Result<_, _>>()?;
    let written = sqlx::query(sql)
        .bind(account.as_str())
        .bind(asked_at)
        .bind(asked_by)
        .bind(refused)
        .bind(b.blocked_until.as_ref().map(secs).transpose()?)
        .bind(bigint(b.revision)?)
        .execute(conn)
        .await
        .map_err(down)?;
    Ok(written.rows_affected() == 1)
}
