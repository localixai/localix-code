//! Enrollment across accounts (docs/RELAY.md, "Enrollment"): each account's open requests, its
//! request count and its refusals behind one lock, judged at the relay's own clock. An account's
//! entry goes once it has nothing left to remember, so the map holds only accounts enrolling now.

use crate::ports::Ticks;
use relay_domain::Sub;
use relay_domain::{
    Acceptance, Asked, CancelReason, DeviceId, EnrollRules, Enrollments, Rid, Target,
};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};

/// The relay's enrollments; `P` is the request as the adapter forwards it.
pub struct Enrolling<P> {
    rules: EnrollRules,
    ticks: Arc<dyn Ticks>,
    accounts: Mutex<BTreeMap<Sub, Enrollments<P>>>,
}

impl<P: Clone> Enrolling<P> {
    /// None yet, under `rules`.
    #[must_use]
    pub fn new(rules: EnrollRules, ticks: Arc<dyn Ticks>) -> Self {
        Self {
            rules,
            ticks,
            accounts: Mutex::default(),
        }
    }

    /// The pending device `from` of `account` asks to be enrolled.
    pub fn request(&self, account: &Sub, (rid, from): (Rid, DeviceId), request: P) -> Asked {
        self.with(account, |e, rules, now| {
            e.request(rules, (rid, from), request, now)
        })
    }

    /// The trusted device `by` accepts `rid`.
    pub fn accept(&self, account: &Sub, rid: &Rid, by: &DeviceId) -> Acceptance {
        self.with(account, |e, rules, now| e.accept(rules, rid, by, now))
    }

    /// The new device `from` reveals its key: the accepter it goes to.
    pub fn reveal(&self, account: &Sub, rid: &Rid, from: &DeviceId) -> Option<DeviceId> {
        self.with(account, |e, rules, now| e.reveal(rules, rid, from, now))
    }

    /// The accepter `by` is done: the new device it goes to.
    pub fn done(&self, account: &Sub, rid: &Rid, by: &DeviceId) -> Option<DeviceId> {
        self.with(account, |e, rules, now| e.done(rules, rid, by, now))
    }

    /// `from` cancels `rid`: who hears of it.
    pub fn cancel(
        &self,
        account: &Sub,
        (rid, from): (&Rid, &DeviceId),
        reason: CancelReason,
    ) -> Vec<Target> {
        self.with(account, |e, rules, now| {
            e.cancel(rules, (rid, from), reason, now)
        })
    }

    /// The requests of `account` no device accepted yet, for its device `to`: not its own.
    pub fn waiting(&self, account: &Sub, to: &DeviceId) -> Vec<P> {
        self.with(account, |e, rules, now| e.waiting(rules, to, now))
    }

    /// Runs one step on `account`'s enrollments and lets the account go when it is idle after.
    fn with<T>(
        &self,
        account: &Sub,
        step: impl FnOnce(&mut Enrollments<P>, &EnrollRules, relay_domain::Moment) -> T,
    ) -> T {
        let now = self.ticks.now();
        let mut accounts = self.accounts.lock().unwrap_or_else(PoisonError::into_inner);
        let enrollments = accounts.entry(account.clone()).or_default();
        let out = step(enrollments, &self.rules, now);
        if enrollments.is_idle() {
            accounts.remove(account);
        }
        out
    }
}

#[cfg(test)]
#[path = "enrolling_tests.rs"]
mod tests;
