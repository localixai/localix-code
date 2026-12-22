//! The in-test store the use cases' unit tests share: the trust logs and the enrollments in maps,
//! each write a compare on its place or revision as the adapters' are, the account's computers by
//! device, a switch that makes it answer as down, one that loses the answer of an entry it wrote,
//! and the wait-free runner of its answers.

use crate::ports::{Appended, Place, TrustStore};
use crate::{StoreCall, StoreDown, ready};
use relay_domain::{Bounds, Computer, DeviceId, Enrollment, Rid, Sub, Timestamp};
use std::collections::BTreeMap;
use std::future::Future;
use std::pin::pin;
use std::sync::Mutex;
use std::task::{Context, Poll, Waker};

/// The value of `future`, which the fakes answer at once.
pub(crate) fn now_of<F: Future>(future: F) -> F::Output {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(out) => out,
        Poll::Pending => panic!("the fakes answer at once"),
    }
}

/// An account's entries and their hashes.
type Log = Vec<(Vec<u8>, [u8; 32])>;

/// Entries by account, written only at the next `seq` after the entry they follow; requests and
/// bounds written only over the revision before theirs.
#[derive(Default)]
pub(crate) struct Store {
    pub(crate) logs: Mutex<BTreeMap<Sub, Log>>,
    pub(crate) down: Mutex<bool>,
    /// An entry is written and its answer lost.
    pub(crate) lost: Mutex<bool>,
    pub(crate) enrolled: Mutex<BTreeMap<Rid, (Sub, Enrollment)>>,
    pub(crate) bounds: Mutex<BTreeMap<Sub, Bounds>>,
    pub(crate) computers: Mutex<BTreeMap<(Sub, DeviceId), Computer>>,
}

impl Store {
    fn is_down(&self) -> bool {
        *self.down.lock().unwrap()
    }

    fn log_write(&self, account: &Sub, at: Place, entry: &[u8], write: bool) -> bool {
        let mut logs = self.logs.lock().unwrap();
        let log = logs.entry(account.clone()).or_default();
        let tip = log.last().map_or([0; 32], |(_, hash)| *hash);
        let next = usize::try_from(at.seq).unwrap() == log.len() + 1 && tip == at.prev;
        if next && write {
            log.push((entry.to_vec(), at.hash));
        }
        next
    }

    fn enrollment_fits(&self, account: &Sub, e: &Enrollment) -> bool {
        let held = self.enrolled.lock().unwrap();
        match held.get(&e.rid) {
            Some((owner, kept)) => owner == account && kept.revision + 1 == e.revision,
            None => e.revision == 1,
        }
    }

    fn bounds_fit(&self, account: &Sub, b: &Bounds) -> bool {
        let held = self.bounds.lock().unwrap();
        held.get(account).map_or(0, |kept| kept.revision) + 1 == b.revision
    }

    fn keep(&self, account: &Sub, e: &Enrollment, b: Option<&Bounds>) {
        let mut held = self.enrolled.lock().unwrap();
        held.insert(e.rid, (account.clone(), e.clone()));
        if let Some(b) = b {
            self.bounds
                .lock()
                .unwrap()
                .insert(account.clone(), b.clone());
        }
    }
}

impl TrustStore for Store {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        if self.is_down() {
            return Box::pin(async { Err(StoreDown) });
        }
        let logs = self.logs.lock().unwrap();
        let log = logs.get(account).map_or(&[][..], Vec::as_slice);
        let after = usize::try_from(after).unwrap().min(log.len());
        let page = log[after..].iter().take(most).map(|(e, _)| e.clone());
        ready(page.collect())
    }

    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended> {
        if self.log_write(account, at, entry, true) {
            if *self.lost.lock().unwrap() {
                return Box::pin(async { Err(StoreDown) });
            }
            ready(Appended::Written)
        } else {
            ready(Appended::Taken)
        }
    }

    fn enrollment<'a>(&'a self, rid: &'a Rid) -> StoreCall<'a, Option<(Sub, Enrollment)>> {
        if self.is_down() {
            return Box::pin(async { Err(StoreDown) });
        }
        ready(self.enrolled.lock().unwrap().get(rid).cloned())
    }

    fn enrollments<'a>(
        &'a self,
        account: &'a Sub,
        now: Timestamp,
    ) -> StoreCall<'a, Vec<Enrollment>> {
        let mut held = self.enrolled.lock().unwrap();
        held.retain(|_, (_, e)| !e.kept_until.has_passed(now));
        let mine = held.values().filter(|(owner, _)| owner == account);
        ready(mine.map(|(_, e)| e.clone()).collect())
    }

    fn bounds<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Bounds> {
        ready(
            self.bounds
                .lock()
                .unwrap()
                .get(account)
                .cloned()
                .unwrap_or_default(),
        )
    }

    fn put_enrollment<'a>(
        &'a self,
        account: &'a Sub,
        e: &'a Enrollment,
        b: Option<&'a Bounds>,
    ) -> StoreCall<'a, Appended> {
        if self.is_down() {
            return Box::pin(async { Err(StoreDown) });
        }
        if !self.enrollment_fits(account, e) || b.is_some_and(|b| !self.bounds_fit(account, b)) {
            return ready(Appended::Taken);
        }
        self.keep(account, e, b);
        ready(Appended::Written)
    }

    fn append_settled<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
        settled: &'a Enrollment,
    ) -> StoreCall<'a, Appended> {
        if !self.enrollment_fits(account, settled) || !self.log_write(account, at, entry, false) {
            return ready(Appended::Taken);
        }
        self.log_write(account, at, entry, true);
        self.keep(account, settled, None);
        ready(Appended::Written)
    }

    fn computers<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Vec<Computer>> {
        if self.is_down() {
            return Box::pin(async { Err(StoreDown) });
        }
        let held = self.computers.lock().unwrap();
        let mine = held.iter().filter(|((owner, _), _)| owner == account);
        ready(mine.map(|(_, c)| c.clone()).collect())
    }

    fn put_computer<'a>(
        &'a self,
        account: &'a Sub,
        computer: &'a Computer,
        giving_way: &'a [DeviceId],
    ) -> StoreCall<'a, ()> {
        if self.is_down() {
            return Box::pin(async { Err(StoreDown) });
        }
        let mut held = self.computers.lock().unwrap();
        for device in giving_way {
            held.remove(&(account.clone(), device.clone()));
        }
        let key = (account.clone(), computer.device.clone());
        held.insert(key, computer.clone());
        ready(())
    }

    fn seen_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        seen: u64,
    ) -> StoreCall<'a, ()> {
        let mut held = self.computers.lock().unwrap();
        if let Some(c) = held.get_mut(&(account.clone(), device.clone())) {
            c.seen = seen;
        }
        ready(())
    }

    fn remote_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        remote: bool,
    ) -> StoreCall<'a, bool> {
        let mut held = self.computers.lock().unwrap();
        let row = held.get_mut(&(account.clone(), device.clone()));
        let found = row.is_some();
        if let Some(c) = row {
            c.remote = remote;
        }
        ready(found)
    }

    fn drop_computer<'a>(&'a self, account: &'a Sub, device: &'a DeviceId) -> StoreCall<'a, ()> {
        self.computers
            .lock()
            .unwrap()
            .remove(&(account.clone(), device.clone()));
        ready(())
    }
}
