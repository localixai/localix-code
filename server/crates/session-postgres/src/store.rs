//! `SessionStore` in Postgres: flows and sessions by the digest of their cookie in schema
//! `session`; a flow taken out by one `DELETE ... RETURNING`; cross-process refresh leases fenced
//! by `(lease_owner, lease_until, lease_epoch)` with no database connection held across upstream
//! HTTP; an ended session returned by its `DELETE`, so the process closes its sockets (`ended.rs`).

use crate::ended;
use crate::lease::PgLease;
use crate::row::{
    CALL_BUDGET, LEASE_BUDGET, SESSION_COLUMNS, SessionRow, bounded, down, session, stored,
};
use session_application::{LeaseResult, Revoked, SessionStore, StoreCall, StoreDown};
use session_domain::{Flow, Profile, ReturnPath, Session, SessionId, Sid, Sub, Timestamp};
use sqlx::PgPool;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex as StdMutex, PoisonError, Weak};
use tokio::sync::Mutex as AsyncMutex;

/// When the per-session single-flight map grows past this, dead weak entries are swept.
const LOCKS_SWEEP_AT: usize = 256;

type Locks = Arc<StdMutex<BTreeMap<String, Weak<AsyncMutex<()>>>>>;

/// The store on the runtime role's pool.
#[derive(Clone, Debug)]
pub struct PgStore {
    pool: PgPool,
    locks: Locks,
}

impl PgStore {
    /// The store on `pool`.
    #[must_use]
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            locks: Arc::default(),
        }
    }

    fn call<'a, T: Send + 'a>(
        &self,
        f: impl Future<Output = Result<T, StoreDown>> + Send + 'a,
    ) -> StoreCall<'a, T> {
        bounded(&self.pool, CALL_BUDGET, f)
    }

    fn session_lock(&self, id: &str) -> Arc<AsyncMutex<()>> {
        let mut locks = self.locks.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(lock) = locks.get(id).and_then(Weak::upgrade) {
            return lock;
        }
        if locks.len() >= LOCKS_SWEEP_AT {
            locks.retain(|_, weak| weak.strong_count() > 0);
        }
        let lock = Arc::new(AsyncMutex::new(()));
        locks.insert(id.to_owned(), Arc::downgrade(&lock));
        lock
    }

    async fn end_tx(
        &self,
        sql: &'static str,
        a: &str,
        b: Option<&str>,
    ) -> Result<Vec<Revoked>, StoreDown> {
        ended::end(&self.pool, sql, a, b).await
    }

    async fn leased(
        &self,
        id: &SessionId,
        owner: &str,
        now: Timestamp,
        until: Timestamp,
    ) -> Result<LeaseResult, StoreDown> {
        let lock = self.session_lock(id.as_str());
        let guard = lock.lock_owned().await;
        let acquired: Option<(Vec<u8>, i64)> = sqlx::query_as(
            "UPDATE session.sessions \
             SET lease_owner = $2, lease_until = $3, lease_epoch = lease_epoch + 1 \
             WHERE id = $1 AND (lease_owner IS NULL OR lease_until <= $4) \
             RETURNING sealed, lease_epoch",
        )
        .bind(id.as_str())
        .bind(owner)
        .bind(stored(until))
        .bind(stored(now))
        .fetch_optional(&self.pool)
        .await
        .map_err(down)?;
        if let Some((sealed, epoch)) = acquired {
            return Ok(LeaseResult::Acquired(Box::new(PgLease {
                pool: self.pool.clone(),
                id: id.as_str().to_owned(),
                owner: owner.to_owned(),
                epoch,
                sealed,
                guard,
            })));
        }
        drop(guard);
        let exists: Option<i32> =
            sqlx::query_scalar("SELECT 1 FROM session.sessions WHERE id = $1")
                .bind(id.as_str())
                .fetch_optional(&self.pool)
                .await
                .map_err(down)?;
        Ok(if exists.is_some() {
            LeaseResult::Busy
        } else {
            LeaseResult::Gone
        })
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
        let pool = &self.pool;
        self.call(async move {
            sqlx::query(
                "DELETE FROM session.flows WHERE digest IN ( \
                     SELECT digest FROM session.flows WHERE began < $1 \
                     LIMIT 100 FOR UPDATE SKIP LOCKED)",
            )
            .bind(stored(cutoff))
            .execute(pool)
            .await
            .map_err(down)?;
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
        let pool = &self.pool;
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
        let pool = &self.pool;
        self.call(async move {
            let (idle, max) = cutoffs;
            sqlx::query(
                "DELETE FROM session.sessions WHERE id IN ( \
                     SELECT id FROM session.sessions WHERE used < $1 OR began < $2 \
                     LIMIT 100 FOR UPDATE SKIP LOCKED)",
            )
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
        let pool = &self.pool;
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
        let pool = &self.pool;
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
        let pool = &self.pool;
        self.call(async move {
            sqlx::query("UPDATE session.sessions SET name = $2, email = $3, login = $4, picture = $5, profiled = $6 WHERE id = $1")
                .bind(id.as_str()).bind(&p.name).bind(&p.email).bind(&p.login).bind(&p.picture).bind(stored(at))
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }

    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Revoked>> {
        self.call(async move {
            Ok(self
                .end_tx(
                    "DELETE FROM session.sessions WHERE id = $1 RETURNING id, sub, grant_digest",
                    id.as_str(),
                    None,
                )
                .await?
                .into_iter()
                .next())
        })
    }

    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<Revoked>> {
        self.call(self.end_tx(
            "DELETE FROM session.sessions WHERE issuer = $1 AND sid = $2 RETURNING id, sub, grant_digest",
            issuer,
            Some(sid.as_str()),
        ))
    }

    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<Revoked>> {
        self.call(self.end_tx(
            "DELETE FROM session.sessions WHERE issuer = $1 AND sub = $2 RETURNING id, sub, grant_digest",
            issuer,
            Some(sub.as_str()),
        ))
    }

    fn first_sight<'a>(
        &'a self,
        issuer: &'a str,
        jti: &'a str,
        times: (Timestamp, Timestamp),
    ) -> StoreCall<'a, bool> {
        self.call(ended::first_sight(&self.pool, (issuer, jti), times))
    }

    fn lease<'a>(
        &'a self,
        id: &'a SessionId,
        owner: &'a str,
        now: Timestamp,
        until: Timestamp,
    ) -> StoreCall<'a, LeaseResult> {
        bounded(&self.pool, LEASE_BUDGET, self.leased(id, owner, now, until))
    }

    fn ready(&self) -> StoreCall<'_, ()> {
        let pool = &self.pool;
        self.call(async move {
            sqlx::query("SELECT 1")
                .execute(pool)
                .await
                .map(drop)
                .map_err(down)
        })
    }
}
