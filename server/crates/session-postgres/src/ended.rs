//! Sessions ended in Postgres, and the back-channel's seen `jti`s. An end is one `DELETE …
//! RETURNING`: what it returns is what the process closes (the relay's sockets of that session's
//! grant, `SessionEvents`). One process serves the database (AGENTS.md, "One process"), so an end
//! is told in the process alone, never kept for another to read.

use crate::row::{down, stored};
use session_application::{Revoked, StoreDown};
use session_domain::{SessionId, Sub, Timestamp};
use sqlx::PgPool;

type EndedRow = (String, String, Option<Vec<u8>>);

fn revoked((id, sub, grant): EndedRow) -> Revoked {
    Revoked {
        id: SessionId::restore(id),
        sub: Sub::new(sub),
        grant_digest: grant.and_then(|g| g.try_into().ok()),
    }
}

/// Ends the sessions `sql` deletes, bound to `a` and, when given, `b`.
pub(crate) async fn end(
    pool: &PgPool,
    sql: &'static str,
    a: &str,
    b: Option<&str>,
) -> Result<Vec<Revoked>, StoreDown> {
    let query = sqlx::query_as::<_, EndedRow>(sql).bind(a);
    let query = match b {
        Some(b) => query.bind(b),
        None => query,
    };
    let rows = query.fetch_all(pool).await.map_err(down)?;
    Ok(rows.into_iter().map(revoked).collect())
}

/// Ends the session `id` only while `(owner, epoch)` still holds its lease.
pub(crate) async fn end_leased(
    pool: &PgPool,
    (id, owner, epoch): (&str, &str, i64),
) -> Result<Option<Revoked>, StoreDown> {
    let row: Option<EndedRow> = sqlx::query_as(
        "DELETE FROM session.sessions WHERE id = $1 AND lease_owner = $2 AND lease_epoch = $3 \
         RETURNING id, sub, grant_digest",
    )
    .bind(id)
    .bind(owner)
    .bind(epoch)
    .fetch_optional(pool)
    .await
    .map_err(down)?;
    Ok(row.map(revoked))
}

/// Records `jti` of `issuer` as seen until `until`; whether no live sighting was recorded before
/// `now`. One statement takes it, so a token replayed at once is refused; the sightings outlive a
/// restart, which an in-memory set would not.
pub(crate) async fn first_sight(
    pool: &PgPool,
    (issuer, jti): (&str, &str),
    (now, until): (Timestamp, Timestamp),
) -> Result<bool, StoreDown> {
    sqlx::query(
        "DELETE FROM session.logout_jtis WHERE (issuer, jti) IN ( \
             SELECT issuer, jti FROM session.logout_jtis WHERE seen_until < $1 LIMIT 100)",
    )
    .bind(stored(now))
    .execute(pool)
    .await
    .map_err(down)?;
    let taken: Option<i32> = sqlx::query_scalar(
        "INSERT INTO session.logout_jtis (issuer, jti, seen_until) VALUES ($1, $2, $3) \
         ON CONFLICT (issuer, jti) DO UPDATE SET seen_until = EXCLUDED.seen_until \
         WHERE session.logout_jtis.seen_until < $4 RETURNING 1",
    )
    .bind(issuer)
    .bind(jti)
    .bind(stored(until))
    .bind(stored(now))
    .fetch_optional(pool)
    .await
    .map_err(down)?;
    Ok(taken.is_some())
}
