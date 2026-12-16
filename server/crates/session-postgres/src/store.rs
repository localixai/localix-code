//! `SessionStore` in Postgres: flows and sessions by the digest of their cookie in schema
//! `session`; a flow taken out by one `DELETE … RETURNING`, so a state is good once however many
//! callbacks present it; ended rows purged by the writes of their kind.

use crate::lease::PgLease;
use crate::row::{
    CALL_BUDGET, LEASE_BUDGET, SESSION_COLUMNS, SessionRow, bounded, down, session, stored,
};
use session_application::{Lease, SessionStore, StoreCall, StoreDown};
use session_domain::{Flow, Profile, ReturnPath, Session, SessionId, Sid, Sub, Timestamp};
use sqlx::PgPool;

/// The store on the runtime role's pool.
#[derive(Clone, Debug)]
pub struct PgStore(PgPool);

impl PgStore {
    /// The store on `pool`.
    #[must_use]
    pub const fn new(pool: PgPool) -> Self {
        Self(pool)
    }

    fn call<'a, T: Send + 'a>(
        &self,
        f: impl Future<Output = Result<T, StoreDown>> + Send + 'a,
    ) -> StoreCall<'a, T> {
        bounded(&self.0, CALL_BUDGET, f)
    }

    async fn ended(
        &self,
        sql: &'static str,
        a: &str,
        b: &str,
    ) -> Result<Vec<SessionId>, StoreDown> {
        let ids: Vec<String> = sqlx::query_scalar(sql)
            .bind(a)
            .bind(b)
            .fetch_all(&self.0)
            .await
            .map_err(down)?;
        Ok(ids.into_iter().map(SessionId::restore).collect())
    }

    async fn leased(&self, id: &SessionId) -> Result<Option<Box<dyn Lease>>, StoreDown> {
        let mut tx = self.0.begin().await.map_err(down)?;
        let sealed: Option<Vec<u8>> =
            sqlx::query_scalar("SELECT sealed FROM session.sessions WHERE id = $1 FOR UPDATE")
                .bind(id.as_str())
                .fetch_optional(&mut *tx)
                .await
                .map_err(down)?;
        let Some(sealed) = sealed else {
            tx.rollback().await.map_err(down)?;
            return Ok(None);
        };
        Ok(Some(Box::new(PgLease {
            tx,
            id: id.as_str().to_owned(),
            sealed,
        })))
    }
}

type FlowRow = (String, String, String, String, bool, i64);

fn flow(row: FlowRow) -> Flow {
    let (state, nonce, verifier, back, quiet, began) = row;
    let began = Timestamp::from_secs(u64::try_from(began).unwrap_or_default());
    Flow {
        state,
        nonce,
        verifier,
        back: ReturnPath::parse(Some(&back)),
        quiet,
        began,
    }
}

impl SessionStore for PgStore {
    fn put_flow(&self, digest: [u8; 32], flow: Flow, cutoff: Timestamp) -> StoreCall<'_, ()> {
        let pool = &self.0;
        self.call(async move {
            sqlx::query("DELETE FROM session.flows WHERE began < $1").bind(stored(cutoff)).execute(pool).await.map_err(down)?;
            sqlx::query("INSERT INTO session.flows (digest, state, nonce, verifier, back, quiet, began) VALUES ($1, $2, $3, $4, $5, $6, $7)")
                .bind(digest.as_slice())
                .bind(&flow.state)
                .bind(&flow.nonce)
                .bind(&flow.verifier)
                .bind(flow.back.as_str())
                .bind(flow.quiet)
                .bind(stored(flow.began))
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn take_flow(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Flow>> {
        let pool = &self.0;
        self.call(async move {
            let row: Option<FlowRow> = sqlx::query_as("DELETE FROM session.flows WHERE digest = $1 RETURNING state, nonce, verifier, back, quiet, began")
                .bind(digest.as_slice())
                .fetch_optional(pool)
                .await
                .map_err(down)?;
            Ok(row.map(flow))
        })
    }

    fn put_session(
        &self,
        digest: [u8; 32],
        s: Session,
        cutoffs: (Timestamp, Timestamp),
    ) -> StoreCall<'_, ()> {
        let pool = &self.0;
        self.call(async move {
            let (idle, max) = cutoffs;
            sqlx::query("DELETE FROM session.sessions WHERE used < $1 OR began < $2")
                .bind(stored(idle))
                .bind(stored(max))
                .execute(pool)
                .await
                .map_err(down)?;
            let p = &s.profile;
            sqlx::query("INSERT INTO session.sessions (id, digest, issuer, sub, sid, sealed, name, email, login, picture, began, used, profiled) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)")
                .bind(s.id.as_str()).bind(digest.as_slice()).bind(&s.account.issuer).bind(s.account.sub.as_str())
                .bind(s.sid.as_str()).bind(&s.sealed).bind(&p.name).bind(&p.email).bind(&p.login).bind(&p.picture)
                .bind(stored(s.began)).bind(stored(s.used)).bind(stored(s.profiled))
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn session(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Session>> {
        let pool = &self.0;
        self.call(async move {
            let sql = format!("SELECT {SESSION_COLUMNS} FROM session.sessions WHERE digest = $1");
            let row: Option<SessionRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
                .bind(digest.as_slice())
                .fetch_optional(pool)
                .await
                .map_err(down)?;
            Ok(row.map(session))
        })
    }

    fn touch<'a>(&'a self, id: &'a SessionId, at: Timestamp) -> StoreCall<'a, ()> {
        let pool = &self.0;
        self.call(async move {
            sqlx::query("UPDATE session.sessions SET used = $2 WHERE id = $1")
                .bind(id.as_str())
                .bind(stored(at))
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn profiled<'a>(&'a self, id: &'a SessionId, p: Profile, at: Timestamp) -> StoreCall<'a, ()> {
        let pool = &self.0;
        self.call(async move {
            sqlx::query("UPDATE session.sessions SET name = $2, email = $3, login = $4, picture = $5, profiled = $6 WHERE id = $1")
                .bind(id.as_str()).bind(&p.name).bind(&p.email).bind(&p.login).bind(&p.picture).bind(stored(at))
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, ()> {
        let pool = &self.0;
        self.call(async move {
            sqlx::query("DELETE FROM session.sessions WHERE id = $1")
                .bind(id.as_str())
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<SessionId>> {
        self.call(self.ended(
            "DELETE FROM session.sessions WHERE issuer = $1 AND sid = $2 RETURNING id",
            issuer,
            sid.as_str(),
        ))
    }

    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<SessionId>> {
        self.call(self.ended(
            "DELETE FROM session.sessions WHERE issuer = $1 AND sub = $2 RETURNING id",
            issuer,
            sub.as_str(),
        ))
    }

    fn lease<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Box<dyn Lease>>> {
        bounded(&self.0, LEASE_BUDGET, self.leased(id))
    }

    fn ready(&self) -> StoreCall<'_, ()> {
        let pool = &self.0;
        self.call(async move {
            sqlx::query("SELECT 1")
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }
}
