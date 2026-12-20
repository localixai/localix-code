//! In-test fakes of the ports, answering at once: a clock the case moves, counted randomness, a
//! toy digest and sealer, a store in a map; the issuer's and the relay's are `testkit_upstream`.

use crate::ports::{
    Clock, Digests, Lease, LeaseResult, Randomness, Revoked, Sealer, SessionEvents, SessionStore,
    StoreCall,
};
use crate::upstream::{Refreshed, Relayed, UserInfo};
use session_domain::{
    Flow, IdClaims, LogoutClaims, Profile, Session, SessionId, Sid, Sub, Timestamp,
};
use std::collections::BTreeMap;
use std::future::{Future, ready};
use std::pin::pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};

/// The value of `future`, which must be ready at once (the fakes never wait).
pub(crate) fn now_of<F: Future>(future: F) -> F::Output {
    let mut future = pin!(future);
    match future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Ready(value) => value,
        Poll::Pending => panic!("a fake waited"),
    }
}

/// Everything a case sets or reads.
#[derive(Default)]
pub(crate) struct Fakes {
    pub(crate) now: AtomicU64,
    pub(crate) counter: AtomicU64,
    pub(crate) flows: Mutex<BTreeMap<[u8; 32], Flow>>,
    pub(crate) sessions: Mutex<BTreeMap<[u8; 32], Session>>,
    pub(crate) id_claims: Mutex<Option<IdClaims>>,
    pub(crate) logout: Mutex<Option<LogoutClaims>>,
    pub(crate) refresh: Mutex<Vec<Refreshed>>,
    pub(crate) userinfo: Mutex<Option<UserInfo>>,
    pub(crate) asked: Mutex<Vec<String>>,
    pub(crate) relay: Mutex<Option<Relayed<(String, u64)>>>,
    /// The relay's answer to a computer taken off; none is `204`.
    pub(crate) forget: Mutex<Option<Relayed<()>>>,
    pub(crate) discovered: AtomicU64,
    /// The logout `jti`s seen, as the store keeps them.
    pub(crate) seen: Mutex<BTreeMap<String, Timestamp>>,
    /// Each session's relay grant digest, as a committed refresh recorded it.
    pub(crate) grants: Mutex<BTreeMap<SessionId, [u8; 32]>>,
    /// The sessions told ended, in order (`SessionEvents`).
    pub(crate) revoked: Mutex<Vec<Revoked>>,
}

impl Fakes {
    pub(crate) fn note(&self, what: impl Into<String>) {
        self.asked.lock().unwrap().push(what.into());
    }
    pub(crate) fn asked(&self, prefix: &str) -> Vec<String> {
        self.asked
            .lock()
            .unwrap()
            .iter()
            .filter(|a| a.starts_with(prefix))
            .cloned()
            .collect()
    }
    pub(crate) fn wait(&self, secs: u64) {
        self.now.fetch_add(secs, Ordering::SeqCst);
    }
}

pub(crate) struct Fake(pub(crate) Arc<Fakes>);

impl Clock for Fake {
    fn now(&self) -> Timestamp {
        Timestamp::from_secs(self.0.now.load(Ordering::SeqCst))
    }
}

impl Randomness for Fake {
    fn token(&self, bytes: usize) -> String {
        format!("r{bytes}-{}", self.0.counter.fetch_add(1, Ordering::SeqCst))
    }
    fn session_id(&self) -> SessionId {
        let n = self.0.counter.fetch_add(1, Ordering::SeqCst);
        SessionId::from_bytes([u8::try_from(n % 256).unwrap(); 16])
    }
}

impl Digests for Fake {
    fn digest(&self, secret: &str) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (i, b) in secret.bytes().enumerate() {
            out[i % 32] = out[i % 32].wrapping_mul(31).wrapping_add(b);
        }
        out
    }
    fn s256(&self, text: &str) -> String {
        format!("s256({text})")
    }
}

impl Sealer for Fake {
    fn seal(&self, id: &SessionId, plain: &str) -> Vec<u8> {
        format!("{}|{plain}", id.as_str()).into_bytes()
    }
    fn open(&self, id: &SessionId, sealed: &[u8]) -> Option<String> {
        let text = String::from_utf8(sealed.to_vec()).ok()?;
        let (for_id, plain) = text.split_once('|')?;
        (for_id == id.as_str()).then(|| plain.to_owned())
    }
}

struct FakeLease(Arc<Fakes>, [u8; 32], Vec<u8>);

impl Lease for FakeLease {
    fn sealed(&self) -> &[u8] {
        &self.2
    }
    fn commit(
        self: Box<Self>,
        sealed: Vec<u8>,
        grant: Option<[u8; 32]>,
    ) -> StoreCall<'static, crate::ports::Settled> {
        if let Some(s) = self.0.sessions.lock().unwrap().get_mut(&self.1) {
            s.sealed = sealed;
            if let Some(g) = grant {
                self.0.grants.lock().unwrap().insert(s.id.clone(), g);
            }
        }
        Box::pin(ready(Ok(Box::new(()) as crate::ports::Settled)))
    }
    fn forget(self: Box<Self>) -> StoreCall<'static, Option<Revoked>> {
        let gone = self.0.sessions.lock().unwrap().remove(&self.1);
        Box::pin(ready(Ok(gone.map(|s| Revoked {
            id: s.id,
            sub: s.account.sub,
            grant_digest: None,
        }))))
    }
    fn release(self: Box<Self>) -> StoreCall<'static, ()> {
        Box::pin(ready(Ok(())))
    }
}

fn done<'a, T: Send + 'a>(value: T) -> StoreCall<'a, T> {
    Box::pin(ready(Ok(value)))
}

impl Fake {
    fn find(&self, id: &SessionId) -> Option<([u8; 32], Session)> {
        let all = self.0.sessions.lock().unwrap();
        all.iter()
            .find(|(_, s)| &s.id == id)
            .map(|(d, s)| (*d, s.clone()))
    }
    fn end_where(&self, keep: impl Fn(&Session) -> bool) -> Vec<Revoked> {
        let mut all = self.0.sessions.lock().unwrap();
        let grants = self.0.grants.lock().unwrap();
        let gone: Vec<Revoked> = all
            .values()
            .filter(|s| !keep(s))
            .map(|s| Revoked {
                id: s.id.clone(),
                sub: s.account.sub.clone(),
                grant_digest: grants.get(&s.id).copied(),
            })
            .collect();
        all.retain(|_, s| keep(s));
        gone
    }
}

impl SessionEvents for Fake {
    fn revoked(&self, events: &[Revoked]) {
        self.0.revoked.lock().unwrap().extend_from_slice(events);
    }
}

impl SessionStore for Fake {
    fn put_flow(&self, digest: [u8; 32], flow: Flow, _cutoff: Timestamp) -> StoreCall<'_, ()> {
        self.0.flows.lock().unwrap().insert(digest, flow);
        done(())
    }
    fn take_flow(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Flow>> {
        done(self.0.flows.lock().unwrap().remove(&digest))
    }
    fn put_session(
        &self,
        digest: [u8; 32],
        session: Session,
        _c: (Timestamp, Timestamp),
    ) -> StoreCall<'_, ()> {
        self.0.sessions.lock().unwrap().insert(digest, session);
        done(())
    }
    fn session(&self, digest: [u8; 32]) -> StoreCall<'_, Option<Session>> {
        done(self.0.sessions.lock().unwrap().get(&digest).cloned())
    }
    fn touch<'a>(&'a self, id: &'a SessionId, at: Timestamp) -> StoreCall<'a, ()> {
        self.0
            .sessions
            .lock()
            .unwrap()
            .values_mut()
            .filter(|s| &s.id == id)
            .for_each(|s| s.used = at);
        done(())
    }
    fn profiled<'a>(
        &'a self,
        id: &'a SessionId,
        profile: Profile,
        at: Timestamp,
    ) -> StoreCall<'a, ()> {
        let mut all = self.0.sessions.lock().unwrap();
        for s in all.values_mut().filter(|s| &s.id == id) {
            s.profile = profile.clone();
            s.profiled = at;
        }
        done(())
    }
    fn end<'a>(&'a self, id: &'a SessionId) -> StoreCall<'a, Option<Revoked>> {
        done(self.end_where(|s| &s.id != id).into_iter().next())
    }
    fn end_sid<'a>(&'a self, issuer: &'a str, sid: &'a Sid) -> StoreCall<'a, Vec<Revoked>> {
        done(self.end_where(|s| !(s.account.issuer == issuer && &s.sid == sid)))
    }
    fn end_sub<'a>(&'a self, issuer: &'a str, sub: &'a Sub) -> StoreCall<'a, Vec<Revoked>> {
        done(self.end_where(|s| !(s.account.issuer == issuer && &s.account.sub == sub)))
    }
    fn first_sight<'a>(
        &'a self,
        _issuer: &'a str,
        jti: &'a str,
        (now, until): (Timestamp, Timestamp),
    ) -> StoreCall<'a, bool> {
        let mut seen = self.0.seen.lock().unwrap();
        let fresh = seen.get(jti).is_none_or(|u| u.has_passed(now));
        if fresh {
            seen.insert(jti.to_owned(), until);
        }
        done(fresh)
    }
    fn lease<'a>(
        &'a self,
        id: &'a SessionId,
        _owner: &'a str,
        _now: Timestamp,
        _until: Timestamp,
    ) -> StoreCall<'a, LeaseResult> {
        let found = self.find(id).map_or(LeaseResult::Gone, |(d, s)| {
            LeaseResult::Acquired(Box::new(FakeLease(Arc::clone(&self.0), d, s.sealed)))
        });
        done(found)
    }
    fn ready(&self) -> StoreCall<'_, ()> {
        done(())
    }
}

pub(crate) use crate::testkit_upstream::{good_issuer, service, signed_in, tokens};
