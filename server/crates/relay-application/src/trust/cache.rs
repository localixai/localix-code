//! The states of the accounts' trust logs kept in memory, bounded, the least-recently used going
//! first. A kept state only ever moves forward: a write or a build that comes after a newer one
//! was kept leaves it. An epoch counts what changed, so a build that began before a write is not
//! kept where nothing is: what it read may be from before a device's removal. A write whose outcome
//! is not known leaves nothing kept and the devices the log held before it, until a state built
//! since says which of them are gone. The devices of a state found to be behind the store's log are
//! remembered the same way.

use relay_domain::{DeviceId, KeyId, LogState, Sub};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

/// The states in memory (bounded by LRU) and the count of writes, which tells a build that raced a write.
pub(super) struct Cache {
    epoch: u64,
    tick: u64,
    max: usize,
    pub(super) states: BTreeMap<Sub, (Arc<LogState>, u64)>,
    /// The devices each log held before entries whose removals may not have been followed.
    doubts: BTreeMap<Sub, BTreeSet<DeviceId>>,
}

impl Cache {
    pub(super) const fn new(max: usize) -> Self {
        Self {
            epoch: 0,
            tick: 0,
            max,
            states: BTreeMap::new(),
            doubts: BTreeMap::new(),
        }
    }

    /// The writes counted so far: a build takes it before it reads the store.
    pub(super) const fn epoch(&self) -> u64 {
        self.epoch
    }

    /// The state kept for `account`, used now.
    pub(super) fn get(&mut self, account: &Sub) -> Option<Arc<LogState>> {
        let entry = self.states.get_mut(account)?;
        self.tick = self.tick.wrapping_add(1);
        entry.1 = self.tick;
        Some(Arc::clone(&entry.0))
    }

    /// Keeps `state`, built since `epoch`: over an older one, or where none is kept when nothing
    /// was written meanwhile. The newest known of the two is the answer.
    pub(super) fn built(
        &mut self,
        account: &Sub,
        state: Arc<LogState>,
        epoch: u64,
    ) -> Arc<LogState> {
        match self.get(account) {
            Some(kept) if kept.seq() > state.seq() => return kept,
            Some(kept) if kept.seq() == state.seq() => {}
            Some(older) => {
                self.missed(account, &older);
                self.moved();
                self.put(account.clone(), Arc::clone(&state));
            }
            None if self.epoch == epoch => self.put(account.clone(), Arc::clone(&state)),
            None => {}
        }
        state
    }

    /// The store took a write that makes `after`: an older kept state moves forward to it. Where
    /// none is kept none is made, since a later write may have been kept and gone meanwhile.
    pub(super) fn written(&mut self, account: &Sub, after: &Arc<LogState>) {
        self.moved();
        if self.get(account).is_some_and(|k| k.seq() < after.seq()) {
            self.put(account.clone(), Arc::clone(after));
        }
    }

    /// Drops what is kept for `account`.
    pub(super) fn forget(&mut self, account: &Sub) {
        self.moved();
        self.states.remove(account);
    }

    /// Whether a write over `before` was taken is not known: nothing is kept for `account`, and what
    /// `before` held is remembered.
    pub(super) fn doubt(&mut self, account: &Sub, before: &LogState) {
        self.forget(account);
        self.missed(account, before);
    }

    /// The log has entries after `before` that this process may not have followed: what `before`
    /// held is remembered, and what is kept stays.
    pub(super) fn missed(&mut self, account: &Sub, before: &LogState) {
        let held = self.doubts.entry(account.clone()).or_default();
        held.extend(before.devices().keys().map(KeyId::device));
    }

    /// Once a state is kept after a `doubt` or a `missed`: that state, and the devices held before
    /// it that it does not trust. Told once.
    pub(super) fn cleared(&mut self, account: &Sub) -> Option<(Arc<LogState>, Vec<DeviceId>)> {
        if !self.doubts.contains_key(account) {
            return None;
        }
        let state = self.get(account)?;
        let before = self.doubts.remove(account)?;
        let gone = before.into_iter().filter(|device| !state.trusts(device));
        let gone = gone.collect();
        Some((state, gone))
    }

    const fn moved(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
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

#[cfg(test)]
#[path = "cache_tests.rs"]
mod tests;
