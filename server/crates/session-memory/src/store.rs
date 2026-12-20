//! Flows and sessions by the digest of their cookie, in maps under one lock; per-session leases
//! serialized by an async mutex inside this process and guarded by `(owner, epoch)` CAS so the
//! memory adapter matches the Postgres lease contract. Gone when the process exits.

use session_application::{
    Lease, LeaseResult, Revoked, SessionStore, Settled, StoreCall, StoreDown,
};
use session_domain::{Flow, Profile, Session, SessionId, Sid, Sub, Timestamp};
use std::collections::BTreeMap;
use std::future::ready;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

#[derive(Clone)]
struct LeaseMeta {
    owner: Option<String>,
    until: Option<Timestamp>,
    epoch: u64,
}

#[derive(Default)]
struct State {
    flows: BTreeMap<[u8; 32], Flow>,
    sessions: BTreeMap<[u8; 32], Session>,
    grants: BTreeMap<String, [u8; 32]>,
    leases: BTreeMap<String, LeaseMeta>,
    locks: BTreeMap<String, Arc<AsyncMutex<()>>>,
    seen: BTreeMap<(String, String), Timestamp>,
}

/// The store in memory.
#[derive(Default)]
pub struct MemoryStore(Arc<Mutex<State>>);

impl std::fmt::Debug for MemoryStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("MemoryStore(..)")
    }
}

fn locked(state: &Mutex<State>) -> MutexGuard<'_, State> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

fn ok<'a, T: Send + 'a>(value: T) -> StoreCall<'a, T> {
    Box::pin(ready(Ok(value)))
}

impl State {
    fn sessions_where(&mut self, gone: impl Fn(&Session) -> bool) -> Vec<Revoked> {
        let mut revoked = Vec::new();
        for s in self.sessions.values() {
            if gone(s) {
                revoked.push(Revoked {
                    id: s.id.clone(),
                    sub: s.account.sub.clone(),
                    grant_digest: self.grants.get(s.id.as_str()).copied(),
                });
            }
        }
        self.sessions.retain(|_, s| !gone(s));
        for r in &revoked {
            self.locks.remove(r.id.as_str());
            self.grants.remove(r.id.as_str());
            self.leases.remove(r.id.as_str());
        }
        revoked
    }

    fn of(&mut self, id: &SessionId) -> Option<&mut Session> {
        self.sessions.values_mut().find(|s| &s.id == id)
    }

    /// Whether `id`'s lease is still `(owner, epoch)`'s; it is let go when so.
    fn settle(&mut self, id: &SessionId, owner: &str, epoch: u64) -> bool {
        let Some(m) = self.leases.get_mut(id.as_str()) else {
            return false;
        };
        let held = m.owner.as_deref() == Some(owner) && m.epoch == epoch;
        if held {
            m.owner = None;
            m.until = None;
        }
        held
    }
}

/// One session's lease: its lock held and fenced by `(owner, epoch)`.
struct MemoryLease {
    state: Arc<Mutex<State>>,
    id: SessionId,
    owner: String,
    epoch: u64,
    sealed: Vec<u8>,
    _guard: OwnedMutexGuard<()>,
}

impl Lease for MemoryLease {
    fn sealed(&self) -> &[u8] {
        &self.sealed
    }

    fn commit(
        self: Box<Self>,
        sealed: Vec<u8>,
        grant: Option<[u8; 32]>,
    ) -> StoreCall<'static, Settled> {
        let MemoryLease {
            state,
            id,
            owner,
            epoch,
            _guard: guard,
            ..
        } = *self;
        let mut s = locked(&state);
        if !s.settle(&id, &owner, epoch) || s.of(&id).is_none() {
            return Box::pin(ready(Err(StoreDown)));
        }
        if let Some(session) = s.of(&id) {
            session.sealed = sealed;
        }
        if let Some(g) = grant {
            s.grants.insert(id.as_str().to_owned(), g);
        }
        drop(s);
        ok(Box::new(guard) as Settled)
    }

    fn forget(self: Box<Self>) -> StoreCall<'static, Option<Revoked>> {
        let mut s = locked(&self.state);
        let held = s
            .leases
            .get(self.id.as_str())
            .is_some_and(|m| m.owner.as_deref() == Some(&self.owner) && m.epoch == self.epoch);
        if !held {
            return ok(None);
        }
        let id = self.id.clone();
        ok(s.sessions_where(|x| x.id == id).into_iter().next())
    }

    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        let _settled = locked(&self.state).settle(&self.id, &self.owner, self.epoch);
        ok(())
    }
}

impl SessionStore for MemoryStore {
    fn put_flow(&self, digest: [u8; 32], flow: Flow, cutoff: Timestamp) -> StoreCall<'_, ()> {
        let mut state = locked(&self.0);
        state.flows.retain(|_, f| f.began >= cutoff);
        state.flows.insert(digest, flow);
        ok(())
    }

    fn take_flow(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Flow>> {
        ok(locked(&self.0).flows.remove(&digest))
    }

    fn put_session(
        &self,
        digest: [u8; 32],
        session: Session,
        cutoffs: (Timestamp, Timestamp),
    ) -> StoreCall<'_, ()> {
        let mut state = locked(&self.0);
        let (idle, max) = cutoffs;
        state.sessions_where(|s| s.used < idle || s.began < max);
        state.sessions.insert(digest, session);
        ok(())
    }

    fn session(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Session>> {
        ok(locked(&self.0).sessions.get(&digest).cloned())
    }

    fn touch<'a>(&'a self, id: &'a SessionId, at: Timestamp) -> StoreCall<'a, ()> {
        if let Some(s) = locked(&self.0).of(id) {
            s.used = at;
        }
        ok(())
    }

    fn profiled<'a>(
        &'a self,
        id: &'a SessionId,
        profile: Profile,
        at: Timestamp,
    ) -> StoreCall<'a, ()> {
        if let Some(s) = locked(&self.0).of(id) {
            s.profile = profile;
            s.profiled = at;
        }
        ok(())
    }

    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Revoked>> {
        ok(locked(&self.0)
            .sessions_where(|s| &s.id == id)
            .into_iter()
            .next())
    }

    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<Revoked>> {
        ok(locked(&self.0).sessions_where(|s| s.account.issuer == issuer && &s.sid == sid))
    }

    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<Revoked>> {
        ok(locked(&self.0).sessions_where(|s| s.account.issuer == issuer && &s.account.sub == sub))
    }

    fn first_sight<'a>(
        &'a self,
        issuer: &'a str,
        jti: &'a str,
        (now, until): (Timestamp, Timestamp),
    ) -> StoreCall<'a, bool> {
        let mut state = locked(&self.0);
        state.seen.retain(|_, u| !u.has_passed(now));
        let key = (issuer.to_owned(), jti.to_owned());
        let fresh = !state.seen.contains_key(&key);
        if fresh {
            state.seen.insert(key, until);
        }
        ok(fresh)
    }

    fn lease<'a>(
        &'a self,
        id: &'a SessionId,
        owner: &'a str,
        now: Timestamp,
        until: Timestamp,
    ) -> StoreCall<'a, LeaseResult> {
        let lock = {
            let mut state = locked(&self.0);
            if state.of(id).is_none() {
                return ok(LeaseResult::Gone);
            }
            Arc::clone(state.locks.entry(id.as_str().to_owned()).or_default())
        };
        let state = Arc::clone(&self.0);
        let owner = owner.to_owned();
        Box::pin(async move {
            let guard = lock.lock_owned().await;
            let mut s = locked(&state);
            let Some(sealed) = s.of(id).map(|sess| sess.sealed.clone()) else {
                return Ok(LeaseResult::Gone);
            };
            let meta = s.leases.entry(id.as_str().to_owned()).or_insert(LeaseMeta {
                owner: None,
                until: None,
                epoch: 0,
            });
            let free = meta.owner.is_none() || meta.until.is_some_and(|u| u <= now);
            if !free {
                return Ok(LeaseResult::Busy);
            }
            meta.owner = Some(owner.clone());
            meta.until = Some(until);
            meta.epoch = meta.epoch.wrapping_add(1);
            let epoch = meta.epoch;
            Ok(LeaseResult::Acquired(Box::new(MemoryLease {
                state: Arc::clone(&state),
                id: id.clone(),
                owner,
                epoch,
                sealed,
                _guard: guard,
            })))
        })
    }

    fn ready(&self) -> StoreCall<'_, ()> {
        ok(())
    }
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
