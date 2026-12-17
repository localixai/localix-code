//! `TrustStore` in memory: each account's entries and their hashes in order, and the enrollments
//! and bounds kept beside them (`enroll.rs`). Every write is one step under the store's one lock,
//! so of two writers for one `seq` or one revision one is written and the other is told the place
//! is taken, as Postgres's transaction tells it; an entry and the request it finishes are written
//! under the same lock, both or neither. The account's computers are a row per device, a new row
//! and the rows giving way to it written under the same lock.

use crate::enroll::Enrolled;
use relay_application::{Appended, Place, StoreCall, TrustStore, ready};
use relay_domain::{Bounds, Computer, DeviceId, Enrollment, Rid, Sub, Timestamp};
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

/// An account's entries and their hashes, in order.
type Log = Vec<(Vec<u8>, [u8; 32])>;

/// What the store holds.
#[derive(Debug, Default)]
struct Held {
    logs: BTreeMap<Sub, Log>,
    enrolled: Enrolled,
    computers: BTreeMap<(Sub, DeviceId), Computer>,
}

impl Held {
    /// Whether `at` is the next place of `account`'s log.
    fn is_next(&self, account: &Sub, at: Place) -> bool {
        let log = self.logs.get(account).map_or(&[][..], Vec::as_slice);
        let tip = log.last().map_or([0; 32], |(_, hash)| *hash);
        u64::try_from(log.len()).is_ok_and(|len| len.saturating_add(1) == at.seq) && tip == at.prev
    }

    fn write(&mut self, account: &Sub, at: Place, entry: &[u8]) {
        let log = self.logs.entry(account.clone()).or_default();
        log.push((entry.to_vec(), at.hash));
    }
}

/// The trust logs and the enrollments, by account.
#[derive(Debug, Default)]
pub struct MemoryTrust(Mutex<Held>);

impl MemoryTrust {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl TrustStore for MemoryTrust {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        let held = self.held();
        let log = held.logs.get(account).map_or(&[][..], Vec::as_slice);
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
        let mut held = self.held();
        if !held.is_next(account, at) {
            return ready(Appended::Taken);
        }
        held.write(account, at, entry);
        ready(Appended::Written)
    }

    fn enrollment<'a>(&'a self, rid: &'a Rid) -> StoreCall<'a, Option<(Sub, Enrollment)>> {
        ready(self.held().enrolled.get(rid))
    }

    fn enrollments<'a>(
        &'a self,
        account: &'a Sub,
        now: Timestamp,
    ) -> StoreCall<'a, Vec<Enrollment>> {
        ready(self.held().enrolled.of(account, now))
    }

    fn bounds<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Bounds> {
        ready(self.held().enrolled.bounds(account))
    }

    fn put_enrollment<'a>(
        &'a self,
        account: &'a Sub,
        enrollment: &'a Enrollment,
        bounds: Option<&'a Bounds>,
    ) -> StoreCall<'a, Appended> {
        let mut held = self.held();
        let fits = held.enrolled.fits(account, enrollment, bounds);
        if fits {
            held.enrolled.keep(account, enrollment, bounds);
        }
        ready(if fits {
            Appended::Written
        } else {
            Appended::Taken
        })
    }

    fn append_settled<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
        settled: &'a Enrollment,
    ) -> StoreCall<'a, Appended> {
        let mut held = self.held();
        if !held.is_next(account, at) || !held.enrolled.fits(account, settled, None) {
            return ready(Appended::Taken);
        }
        held.write(account, at, entry);
        held.enrolled.keep(account, settled, None);
        ready(Appended::Written)
    }

    fn computers<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Vec<Computer>> {
        let held = self.held();
        let mine = held.computers.iter().filter(|((a, _), _)| a == account);
        ready(mine.map(|(_, c)| c.clone()).collect())
    }

    fn put_computer<'a>(
        &'a self,
        account: &'a Sub,
        computer: &'a Computer,
        giving_way: &'a [DeviceId],
    ) -> StoreCall<'a, ()> {
        let mut held = self.held();
        for device in giving_way {
            held.computers.remove(&(account.clone(), device.clone()));
        }
        let key = (account.clone(), computer.device.clone());
        held.computers.insert(key, computer.clone());
        ready(())
    }

    fn seen_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        seen: u64,
    ) -> StoreCall<'a, ()> {
        let mut held = self.held();
        if let Some(row) = held.computers.get_mut(&(account.clone(), device.clone())) {
            row.seen = seen;
        }
        ready(())
    }

    fn remote_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        remote: bool,
    ) -> StoreCall<'a, bool> {
        let mut held = self.held();
        let row = held.computers.get_mut(&(account.clone(), device.clone()));
        let found = row.is_some();
        if let Some(row) = row {
            row.remote = remote;
        }
        ready(found)
    }

    fn drop_computer<'a>(&'a self, account: &'a Sub, device: &'a DeviceId) -> StoreCall<'a, ()> {
        let key = (account.clone(), device.clone());
        self.held().computers.remove(&key);
        ready(())
    }
}

#[cfg(test)]
#[path = "trust_tests.rs"]
mod tests;
