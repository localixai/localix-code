//! The trust logs (docs/RELAY.md, "Trust log"): an entry is taken by the domain's `apply` against
//! the account's state, then written at its `seq` by the store's compare-and-swap, so of two
//! writers racing for one `seq` one wins and the other is answered with the log's tip. The store
//! is the truth; the state of each account is kept in memory, built from the store's entries on
//! first use and moved forward by each write. A build that raced a write is not kept (an epoch
//! counts the writes), so the memory never falls behind a write it saw.

use crate::ports::{Appended, Place, TrustStore};
use crate::{Clock, StoreDown};
use relay_domain::{Change, Crypto, DeviceId, Enrollment, Entry, LogRefusal, LogState};
use relay_domain::{Sub, Timestamp};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// The most entries one read of the log answers.
pub const PAGE_MOST: usize = 256;
/// How many entries a build of the state reads at once.
const BUILD_PAGE: usize = 1024;
/// The most accounts whose trust-log state is kept in memory at once; least-recently used go first.
const CACHE_MAX: usize = 4096;

/// One page of a log, after a `seq`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page {
    /// The log's state when the page was read.
    pub state: Arc<LogState>,
    /// The entries' bytes, in order.
    pub entries: Vec<Vec<u8>>,
    /// Whether more entries follow the page.
    pub more: bool,
}

/// An entry taken into the log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Taken {
    /// The log after it.
    pub state: Arc<LogState>,
    /// What it changed.
    pub change: Change,
}

/// Why an entry was not taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotTaken {
    /// Not the next entry of the log, whose tip is this: read the log and build the entry again.
    Conflict {
        /// The log's `seq`.
        seq: u64,
        /// The log's head.
        head: [u8; 32],
    },
    /// The entry breaks a rule of the log.
    Refused(LogRefusal),
    /// A device added by an enrollment key past its `expires_at`.
    Expired,
    /// The request the entry was to finish is not finishable by it, or changed meanwhile.
    Enrollment,
    /// The store could not be reached.
    Down,
}

/// The log before an entry, after it, what it changes and the device that signed it.
type Next = (Arc<LogState>, LogState, Change, DeviceId);

/// The states in memory (bounded by LRU) and the count of writes, which tells a build that raced a write.
struct Cache {
    epoch: u64,
    tick: u64,
    max: usize,
    states: BTreeMap<Sub, (Arc<LogState>, u64)>,
}

impl Cache {
    fn new(max: usize) -> Self {
        Self {
            epoch: 0,
            tick: 0,
            max,
            states: BTreeMap::new(),
        }
    }

    fn get(&mut self, account: &Sub) -> Option<Arc<LogState>> {
        let entry = self.states.get_mut(account)?;
        self.tick = self.tick.wrapping_add(1);
        entry.1 = self.tick;
        Some(Arc::clone(&entry.0))
    }

    fn put(&mut self, account: Sub, state: Arc<LogState>) {
        if !self.states.contains_key(&account)
            && self.states.len() >= self.max
            && let Some(oldest) = self
                .states
                .iter()
                .min_by_key(|(_, (_, used))| *used)
                .map(|(k, _)| k.clone())
        {
            self.states.remove(&oldest);
        }
        self.tick = self.tick.wrapping_add(1);
        self.states.insert(account, (state, self.tick));
    }
}

/// The accounts' trust logs.
pub struct TrustLog {
    store: Arc<dyn TrustStore>,
    crypto: Arc<dyn Crypto>,
    clock: Arc<dyn Clock>,
    cache: Mutex<Cache>,
}

impl TrustLog {
    /// The logs in `store`, checked with `crypto`; `clock` judges an enrollment key's expiry.
    #[must_use]
    pub fn new(store: Arc<dyn TrustStore>, crypto: Arc<dyn Crypto>, clock: Arc<dyn Clock>) -> Self {
        Self::with_capacity(store, crypto, clock, CACHE_MAX)
    }

    /// The logs in `store`, keeping at most `max` account states in memory.
    #[must_use]
    pub(crate) fn with_capacity(
        store: Arc<dyn TrustStore>,
        crypto: Arc<dyn Crypto>,
        clock: Arc<dyn Clock>,
        max: usize,
    ) -> Self {
        Self {
            store,
            crypto,
            clock,
            cache: Mutex::new(Cache::new(max.max(1))),
        }
    }

    /// The state of `account`'s log.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot be read, or holds an entry the rules refuse.
    pub async fn state(&self, account: &Sub) -> Result<Arc<LogState>, StoreDown> {
        let cached = self.cache().get(account);
        if let Some(state) = cached {
            return Ok(state);
        }
        self.build(account).await
    }

    /// Whether the store answers: a read of the log of an account no one has (the empty subject),
    /// so the relay is ready only while it can admit devices by their logs.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn ready(&self) -> Result<(), StoreDown> {
        self.store.entries(&Sub::new(""), 0, 1).await.map(drop)
    }

    /// The entries of `account`'s log after `after`, at most `PAGE_MOST`.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn page(&self, account: &Sub, after: u64) -> Result<Page, StoreDown> {
        let mut entries = self.store.entries(account, after, PAGE_MOST + 1).await?;
        let more = entries.len() > PAGE_MOST;
        entries.truncate(PAGE_MOST);
        let state = self.state(account).await?;
        Ok(Page {
            state,
            entries,
            more,
        })
    }

    /// Takes `bytes` into `account`'s log.
    ///
    /// # Errors
    /// Why it was not taken.
    pub async fn append(&self, account: &Sub, bytes: &[u8]) -> Result<Taken, NotTaken> {
        let (before, after, change, _signer) = self.next(account, bytes).await?;
        let place = Place {
            seq: after.seq(),
            prev: *before.head(),
            hash: *after.head(),
        };
        let appended = self.store.append(account, place, bytes).await;
        self.settle(account, appended, after, change).await
    }

    /// Takes `bytes` into `account`'s log together with the request it finishes: `settled` gives
    /// the request ended `done` for the change, the device that signed the entry and its `seq`, or
    /// none when the entry is not the add it may finish. Both are written in one transaction, or neither.
    ///
    /// # Errors
    /// Why it was not taken; `Enrollment` when the request is not this entry's to finish now.
    pub async fn append_settled(
        &self,
        account: &Sub,
        bytes: &[u8],
        settled: impl FnOnce(&Change, &DeviceId, u64) -> Option<Enrollment>,
    ) -> Result<(Taken, Enrollment), NotTaken> {
        let (before, after, change, signer) = self.next(account, bytes).await?;
        let done = settled(&change, &signer, after.seq()).ok_or(NotTaken::Enrollment)?;
        let place = Place {
            seq: after.seq(),
            prev: *before.head(),
            hash: *after.head(),
        };
        let appended = self
            .store
            .append_settled(account, place, bytes, &done)
            .await;
        match self.settle(account, appended, after, change).await {
            Ok(taken) => Ok((taken, done)),
            Err(NotTaken::Conflict { seq, .. }) if seq == before.seq() => Err(NotTaken::Enrollment),
            Err(other) => Err(other),
        }
    }

    /// The store of the logs, which keeps the enrollments too.
    #[must_use]
    pub fn store(&self) -> Arc<dyn TrustStore> {
        Arc::clone(&self.store)
    }

    /// The log before `bytes`, after it, what it changes and the device that signed it.
    async fn next(&self, account: &Sub, bytes: &[u8]) -> Result<Next, NotTaken> {
        let entry = Entry::parse(bytes).map_err(NotTaken::Refused)?;
        let before = self.state(account).await.map_err(|_down| NotTaken::Down)?;
        let mut after = LogState::clone(&before);
        let change = match after.apply(&entry, self.crypto.as_ref()) {
            Ok(change) => change,
            Err(LogRefusal::NotNext) => return Err(conflict(&before)),
            Err(refusal) => return Err(NotTaken::Refused(refusal)),
        };
        if let Change::Added {
            key_expires: Some(expires_at),
            ..
        } = change
            && Timestamp::from_secs(expires_at).has_passed(self.clock.now())
        {
            return Err(NotTaken::Expired);
        }
        Ok((before, after, change, entry.unsigned().signer.device()))
    }

    /// What a write of `after` came to: taken, or the tip it missed.
    async fn settle(
        &self,
        account: &Sub,
        appended: Result<Appended, StoreDown>,
        after: LogState,
        change: Change,
    ) -> Result<Taken, NotTaken> {
        match appended.map_err(|_down| NotTaken::Down)? {
            Appended::Written => Ok(Taken {
                state: self.written(account, after),
                change,
            }),
            Appended::Taken => {
                self.forget(account);
                let fresh = self.build(account).await.map_err(|_down| NotTaken::Down)?;
                Err(conflict(&fresh))
            }
        }
    }

    /// Builds the state from the store's entries; kept unless a write came meanwhile.
    async fn build(&self, account: &Sub) -> Result<Arc<LogState>, StoreDown> {
        let epoch = self.cache().epoch;
        let mut state = LogState::empty();
        loop {
            let entries = self.store.entries(account, state.seq(), BUILD_PAGE).await?;
            for bytes in &entries {
                let entry = Entry::parse(bytes).map_err(|_broken| StoreDown)?;
                state
                    .apply(&entry, self.crypto.as_ref())
                    .map_err(|_broken| StoreDown)?;
            }
            if entries.len() < BUILD_PAGE {
                break;
            }
        }
        let state = Arc::new(state);
        let mut cache = self.cache();
        if cache.epoch == epoch {
            cache.put(account.clone(), Arc::clone(&state));
        }
        Ok(state)
    }

    /// Moves the kept state forward by a write, when it is the state the write followed.
    fn written(&self, account: &Sub, after: LogState) -> Arc<LogState> {
        let after = Arc::new(after);
        let mut cache = self.cache();
        cache.epoch = cache.epoch.wrapping_add(1);
        let follows = cache
            .states
            .get(account)
            .is_some_and(|(kept, _)| kept.seq().saturating_add(1) == after.seq());
        if follows {
            cache.put(account.clone(), Arc::clone(&after));
        } else {
            cache.states.remove(account);
        }
        after
    }

    fn forget(&self, account: &Sub) {
        let mut cache = self.cache();
        cache.epoch = cache.epoch.wrapping_add(1);
        cache.states.remove(account);
    }

    fn cache(&self) -> MutexGuard<'_, Cache> {
        self.cache.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The 409 of a log whose tip is `state`'s.
fn conflict(state: &LogState) -> NotTaken {
    NotTaken::Conflict {
        seq: state.seq(),
        head: *state.head(),
    }
}

#[cfg(test)]
#[path = "trust_tests.rs"]
mod tests;
