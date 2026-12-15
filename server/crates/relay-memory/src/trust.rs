//! `TrustStore` in memory: each account's entries and their hashes in order. An append is one
//! step under the store's lock, so of two writers for one `seq` one is written and the other is
//! told the place is taken, as Postgres's transaction tells it.

use relay_application::{Appended, Place, StoreCall, TrustStore, ready};
use relay_domain::Sub;
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

/// An account's entries and their hashes, in order.
type Log = Vec<(Vec<u8>, [u8; 32])>;

/// The trust logs by account.
#[derive(Debug, Default)]
pub struct MemoryTrust(Mutex<BTreeMap<Sub, Log>>);

impl TrustStore for MemoryTrust {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        let all = lock(&self.0);
        let log = all.get(account).map_or(&[][..], Vec::as_slice);
        let skip = usize::try_from(after).unwrap_or(usize::MAX);
        let page = log.iter().skip(skip).take(most);
        ready(page.map(|(entry, _)| entry.clone()).collect())
    }

    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended> {
        let mut all = lock(&self.0);
        let log = all.entry(account.clone()).or_default();
        let tip = log.last().map_or([0; 32], |(_, hash)| *hash);
        let next = u64::try_from(log.len()).is_ok_and(|len| len.saturating_add(1) == at.seq);
        if !next || tip != at.prev {
            return ready(Appended::Taken);
        }
        log.push((entry.to_vec(), at.hash));
        ready(Appended::Written)
    }
}

/// The guarded logs; a panic elsewhere never poisons the store for good.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "trust_tests.rs"]
mod tests;
