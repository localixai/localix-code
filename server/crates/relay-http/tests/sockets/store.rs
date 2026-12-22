//! A trust store in memory whose next write goes wrong the way a database's can: the entry is
//! written and its answer is lost, the reads after it fail too, its answer waits until the test
//! lets it through, or it is answered as down and comes to the log only later. Everything else is `MemoryTrust`'s.

use super::harness::{Lab, settings};
use relay_application::{Appended, Place, StoreCall, StoreDown, TrustStore};
use relay_domain::{Bounds, Computer, DeviceId, Enrollment, Rid, Span, Sub, Timestamp};
use relay_memory::MemoryTrust;
use relay_testkit::TestIssuer;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

/// What becomes of the next entry's write: always written, at once but for `Late`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fault {
    /// Its answer is lost.
    Lost,
    /// Its answer is lost and the log cannot be read until `mend`.
    LostAndBlind,
    /// Its answer comes once the test notifies `answer`.
    Held,
    /// It is answered as down, and is in the log only once the test calls `land`.
    Late,
}

/// A write not in the log yet.
type Unlanded = (Sub, Place, Vec<u8>);

/// The store.
#[derive(Default)]
pub(crate) struct Faulty {
    inner: MemoryTrust,
    next: Mutex<Option<Fault>>,
    blind: AtomicBool,
    late: Mutex<Option<Unlanded>>,
    /// Notified once a held write is in the log.
    pub(crate) written: Notify,
    /// Lets a held answer through.
    pub(crate) answer: Notify,
}

impl Faulty {
    /// The next entry's write ends as `fault` says.
    pub(crate) fn fail(&self, fault: Fault) {
        *self.next.lock().unwrap() = Some(fault);
    }

    /// The log can be read again.
    pub(crate) fn mend(&self) {
        self.blind.store(false, Ordering::SeqCst);
    }

    /// The late write comes to the log.
    pub(crate) async fn land(&self) {
        let late = self.late.lock().unwrap().take();
        let (account, at, entry) = late.expect("a late write");
        let came = self.inner.append(&account, at, &entry).await;
        assert_eq!(came, Ok(Appended::Written));
    }

    /// `write`, already in the log, answered as the fault set for it says.
    fn answered<'a>(&'a self, write: StoreCall<'a, Appended>) -> StoreCall<'a, Appended> {
        let fault = self.next.lock().unwrap().take();
        Box::pin(async move {
            let came = write.await?;
            match fault {
                None => return Ok(came),
                Some(Fault::Lost | Fault::Late) => {}
                Some(Fault::LostAndBlind) => self.blind.store(true, Ordering::SeqCst),
                Some(Fault::Held) => {
                    self.written.notify_one();
                    self.answer.notified().await;
                    return Ok(came);
                }
            }
            Err(StoreDown)
        })
    }
}

impl Lab {
    /// A relay whose trust logs are kept in `store`.
    pub(crate) async fn over(store: &Arc<Faulty>) -> Self {
        let kept = Arc::clone(store) as Arc<dyn TrustStore>;
        let issuer = TestIssuer::new(0);
        Self::of(issuer, settings(), Span::from_secs(1), kept).await
    }
}

impl TrustStore for Faulty {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        if self.blind.load(Ordering::SeqCst) {
            return Box::pin(async { Err(StoreDown) });
        }
        self.inner.entries(account, after, most)
    }

    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended> {
        if *self.next.lock().unwrap() == Some(Fault::Late) {
            *self.next.lock().unwrap() = None;
            *self.late.lock().unwrap() = Some((account.clone(), at, entry.to_vec()));
            return Box::pin(async { Err(StoreDown) });
        }
        self.answered(self.inner.append(account, at, entry))
    }

    fn enrollment<'a>(&'a self, rid: &'a Rid) -> StoreCall<'a, Option<(Sub, Enrollment)>> {
        self.inner.enrollment(rid)
    }

    fn enrollments<'a>(
        &'a self,
        account: &'a Sub,
        now: Timestamp,
    ) -> StoreCall<'a, Vec<Enrollment>> {
        self.inner.enrollments(account, now)
    }

    fn bounds<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Bounds> {
        self.inner.bounds(account)
    }

    fn put_enrollment<'a>(
        &'a self,
        account: &'a Sub,
        enrollment: &'a Enrollment,
        bounds: Option<&'a Bounds>,
    ) -> StoreCall<'a, Appended> {
        self.inner.put_enrollment(account, enrollment, bounds)
    }

    fn append_settled<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
        settled: &'a Enrollment,
    ) -> StoreCall<'a, Appended> {
        self.answered(self.inner.append_settled(account, at, entry, settled))
    }

    fn computers<'a>(&'a self, account: &'a Sub) -> StoreCall<'a, Vec<Computer>> {
        self.inner.computers(account)
    }

    fn put_computer<'a>(
        &'a self,
        account: &'a Sub,
        computer: &'a Computer,
        giving_way: &'a [DeviceId],
    ) -> StoreCall<'a, ()> {
        self.inner.put_computer(account, computer, giving_way)
    }

    fn seen_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        seen: u64,
    ) -> StoreCall<'a, ()> {
        self.inner.seen_computer(account, device, seen)
    }

    fn remote_computer<'a>(
        &'a self,
        account: &'a Sub,
        device: &'a DeviceId,
        remote: bool,
    ) -> StoreCall<'a, bool> {
        self.inner.remote_computer(account, device, remote)
    }

    fn drop_computer<'a>(&'a self, account: &'a Sub, device: &'a DeviceId) -> StoreCall<'a, ()> {
        self.inner.drop_computer(account, device)
    }
}
