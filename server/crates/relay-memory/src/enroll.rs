//! The enrollments and bounds the memory store keeps: each request by its id with the account it
//! is of, each account's bounds, and the compare a write makes on their revisions. A request kept
//! past its `kept_until` is forgotten when the account's requests are next read.

use relay_domain::{Bounds, Enrollment, Rid, Sub, Timestamp};
use std::collections::BTreeMap;

/// Requests by id, and bounds by account.
#[derive(Debug, Default)]
pub(crate) struct Enrolled {
    requests: BTreeMap<Rid, (Sub, Enrollment)>,
    bounds: BTreeMap<Sub, Bounds>,
}

impl Enrolled {
    pub(crate) fn get(&self, rid: &Rid) -> Option<(Sub, Enrollment)> {
        self.requests.get(rid).cloned()
    }

    /// The requests of `account`, those past their time forgotten first.
    pub(crate) fn of(&mut self, account: &Sub, now: Timestamp) -> Vec<Enrollment> {
        self.requests
            .retain(|_, (_, e)| !e.kept_until.has_passed(now));
        let mine = self.requests.values().filter(|(owner, _)| owner == account);
        mine.map(|(_, e)| e.clone()).collect()
    }

    pub(crate) fn bounds(&self, account: &Sub) -> Bounds {
        self.bounds.get(account).cloned().unwrap_or_default()
    }

    /// Whether `e` (and `b`) follow the revisions held: one more, or the first.
    pub(crate) fn fits(&self, account: &Sub, e: &Enrollment, b: Option<&Bounds>) -> bool {
        let request = match self.requests.get(&e.rid) {
            Some((owner, kept)) => {
                owner == account && kept.revision.saturating_add(1) == e.revision
            }
            None => e.revision == 1,
        };
        let held = self.bounds.get(account).map_or(0, |kept| kept.revision);
        request && b.is_none_or(|b| held.saturating_add(1) == b.revision)
    }

    pub(crate) fn keep(&mut self, account: &Sub, e: &Enrollment, b: Option<&Bounds>) {
        self.requests.insert(e.rid, (account.clone(), e.clone()));
        if let Some(b) = b {
            self.bounds.insert(account.clone(), b.clone());
        }
    }
}

#[cfg(test)]
#[path = "enroll_tests.rs"]
mod tests;
