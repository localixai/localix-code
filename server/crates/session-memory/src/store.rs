//! Flows and sessions by the digest of their cookie, in maps under one lock; the leases in a map
//! of async locks by session id, each made on first use and dropped with its session.

use session_application::{Lease, SessionStore, StoreCall};
use session_domain::{Flow, Profile, Session, SessionId, Sid, Sub, Timestamp};
use std::collections::BTreeMap;
use std::future::ready;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

#[derive(Default)]
struct State {
    flows: BTreeMap<[u8; 32], Flow>,
    sessions: BTreeMap<[u8; 32], Session>,
    locks: BTreeMap<String, Arc<AsyncMutex<()>>>,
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

fn now<'a, T: Send + 'a>(value: T) -> StoreCall<'a, T> {
    Box::pin(ready(Ok(value)))
}

impl State {
    fn sessions_where(&mut self, gone: impl Fn(&Session) -> bool) -> Vec<SessionId> {
        let ids: Vec<SessionId> = self
            .sessions
            .values()
            .filter(|s| gone(s))
            .map(|s| s.id.clone())
            .collect();
        self.sessions.retain(|_, s| !gone(s));
        for id in &ids {
            self.locks.remove(id.as_str());
        }
        ids
    }

    fn of(&mut self, id: &SessionId) -> Option<&mut Session> {
        self.sessions.values_mut().find(|s| &s.id == id)
    }
}

/// One session's lease: its lock held, and where to write the rotated token.
struct MemoryLease {
    state: Arc<Mutex<State>>,
    id: SessionId,
    sealed: Vec<u8>,
    _guard: OwnedMutexGuard<()>,
}

impl Lease for MemoryLease {
    fn sealed(&self) -> &[u8] {
        &self.sealed
    }

    fn commit(self: Box<Self>, sealed: Vec<u8>) -> StoreCall<'static, ()> {
        if let Some(s) = locked(&self.state).of(&self.id) {
            s.sealed = sealed;
        }
        now(())
    }

    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        now(())
    }
}

impl SessionStore for MemoryStore {
    fn put_flow(&self, digest: [u8; 32], flow: Flow, cutoff: Timestamp) -> StoreCall<'_, ()> {
        let mut state = locked(&self.0);
        state.flows.retain(|_, f| f.began >= cutoff);
        state.flows.insert(digest, flow);
        now(())
    }

    fn take_flow(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Flow>> {
        now(locked(&self.0).flows.remove(&digest))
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
        now(())
    }

    fn session(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Session>> {
        now(locked(&self.0).sessions.get(&digest).cloned())
    }

    fn touch<'a>(&'a self, id: &'a SessionId, at: Timestamp) -> StoreCall<'a, ()> {
        if let Some(s) = locked(&self.0).of(id) {
            s.used = at;
        }
        now(())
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
        now(())
    }

    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, ()> {
        locked(&self.0).sessions_where(|s| &s.id == id);
        now(())
    }

    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<SessionId>> {
        now(locked(&self.0).sessions_where(|s| s.account.issuer == issuer && &s.sid == sid))
    }

    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<SessionId>> {
        now(locked(&self.0).sessions_where(|s| s.account.issuer == issuer && &s.account.sub == sub))
    }

    fn lease<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Box<dyn Lease>>> {
        let lock = {
            let mut state = locked(&self.0);
            if state.of(id).is_none() {
                return now(None);
            }
            Arc::clone(state.locks.entry(id.as_str().to_owned()).or_default())
        };
        let state = Arc::clone(&self.0);
        Box::pin(async move {
            let guard = lock.lock_owned().await;
            let sealed = locked(&state).of(id).map(|s| s.sealed.clone());
            Ok(sealed.map(|sealed| {
                Box::new(MemoryLease {
                    state,
                    id: id.clone(),
                    sealed,
                    _guard: guard,
                }) as Box<dyn Lease>
            }))
        })
    }

    fn ready(&self) -> StoreCall<'_, ()> {
        now(())
    }
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
