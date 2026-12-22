//! The issuer's keys as the gate holds them (docs/RELAY.md, "Admission"): fetched on first use,
//! again on a `kid` they lack and once they are past their age, at most once per gap, callers at
//! once coalesced onto one fetch, which goes on when they hang up. A key the issuer withdrew is so
//! refused soon after, and an issuer that does not answer leaves its last keys standing for a while.

use crate::ports::{IssuerKey, IssuerKeys, Ticks};
use core::future::Future;
use core::pin::Pin;
use core::task::{Context, Poll, Waker};
use relay_domain::{KeyRefresh, Moment, Span};
use std::sync::{Arc, Mutex, PoisonError};

/// Past this since the issuer's keys were read, they are read again before a token is judged by
/// them: the age the issuer publishes them for, so a key it withdraws is refused soon after. The
/// moment is looked at when a token comes, never waited for (LS-EVT-1).
const KEYS_FRESH: Span = Span::from_secs(600);

/// How long the keys last read are taken while the issuer does not answer: past the life of any
/// token it made before it went.
pub(crate) const KEYS_KEPT: Span = Span::from_secs(3600);

/// The issuer's keys as last fetched, when they may be fetched again, and waiters coalesced on an
/// in-flight fetch.
struct Keys {
    known: Option<Arc<[IssuerKey]>>,
    /// When `known` was read.
    read: Moment,
    refresh: KeyRefresh,
    fetching: bool,
    waiters: Vec<Waker>,
}

/// The keys, shared with the fetch under way, which outlives the caller that started it.
type Shared = Arc<Mutex<Keys>>;

/// A fetch under way: when it ends, answered or not, `fetching` clears and its waiters wake.
struct Fetch(Shared);

impl Fetch {
    /// Takes what the issuer answered at `now`; without an answer the keys held stay.
    fn answered(self, fetched: Option<Vec<IssuerKey>>, now: Moment) {
        if let Some(fetched) = fetched {
            let mut keys = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            keys.known = Some(fetched.into());
            keys.read = now;
        }
    }
}

impl Drop for Fetch {
    fn drop(&mut self) {
        let waiters = {
            let mut keys = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            keys.fetching = false;
            std::mem::take(&mut keys.waiters)
        };
        for waker in waiters {
            waker.wake();
        }
    }
}

/// Waits for the fetch under way to end.
struct WaitFetch<'a>(&'a Mutex<Keys>);

impl Future for WaitFetch<'_> {
    type Output = ();

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        let mut keys = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if !keys.fetching {
            return Poll::Ready(());
        }
        if !keys.waiters.iter().any(|w| w.will_wake(cx.waker())) {
            keys.waiters.push(cx.waker().clone());
        }
        Poll::Pending
    }
}

/// The keys held, and the issuer they are fetched from.
pub(crate) struct HeldKeys {
    issuer: Arc<dyn IssuerKeys>,
    ticks: Arc<dyn Ticks>,
    keys: Shared,
}

impl HeldKeys {
    /// None held yet; those of `issuer`, fetched at most once per `gap` of `ticks`.
    pub(crate) fn new(issuer: Arc<dyn IssuerKeys>, ticks: Arc<dyn Ticks>, gap: Span) -> Self {
        Self {
            issuer,
            ticks,
            keys: Arc::new(Mutex::new(Keys {
                known: None,
                read: Moment::from_millis(0),
                refresh: KeyRefresh::new(gap),
                fetching: false,
                waiters: Vec::new(),
            })),
        }
    }

    /// The keys a token is judged by: those held while they are fresh, else as the issuer
    /// publishes them now, or those held a while longer when it does not answer.
    pub(crate) async fn current(&self) -> Option<Arc<[IssuerKey]>> {
        if let Some(fresh) = self.held(KEYS_FRESH) {
            return Some(fresh);
        }
        drop(self.refetch().await);
        self.held(KEYS_KEPT)
    }

    /// The keys held, when they were read less than `age` ago.
    pub(crate) fn held(&self, age: Span) -> Option<Arc<[IssuerKey]>> {
        let now = self.ticks.now();
        let keys = self.keys.lock().unwrap_or_else(PoisonError::into_inner);
        let young = !keys.read.after(age).has_passed(now);
        keys.known.clone().filter(|_| young)
    }

    /// The keys held once a fetch has ended: the one under way, or a new one when the gap allows
    /// it; none without waiting when it does not. The fetch is nobody's: a caller that goes away
    /// leaves it to the next, so hanging up never spends the gap for nothing.
    pub(crate) async fn refetch(&self) -> Option<Arc<[IssuerKey]>> {
        if self.start()? {
            let (fetch, ticks) = (Fetch(Arc::clone(&self.keys)), Arc::clone(&self.ticks));
            self.issuer
                .fetch(Box::new(move |keys| fetch.answered(keys, ticks.now())));
        }
        WaitFetch(&self.keys).await;
        self.held(KEYS_KEPT)
    }

    /// Whether the caller is to start a fetch (`true`, counted as started) or to wait for the one
    /// under way; `None` when the gap allows no fetch yet.
    fn start(&self) -> Option<bool> {
        let mut keys = self.keys.lock().unwrap_or_else(PoisonError::into_inner);
        if keys.fetching {
            return Some(false);
        }
        keys.fetching = keys.refresh.claim(self.ticks.now());
        keys.fetching.then_some(true)
    }
}

#[cfg(test)]
#[path = "keys_tests.rs"]
mod tests;
