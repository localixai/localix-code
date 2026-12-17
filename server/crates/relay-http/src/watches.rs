//! Held requests for the account's computers (docs/RELAY.md, "Computers"): `GET
//! /v1/computers?wait=<revision>` waits for the list to change. Each account with a request held
//! has one channel; the place a change is made (a link opening or ending, `remote` switched, a row
//! removed) wakes the account's holders through it, and nothing else wakes them but each
//! request's own deadline (LS-EVT-1). An account holds at most so many requests; the channel goes
//! with its last holder, so a change with nobody waiting keeps nothing. The revision is a word of
//! the answer's bytes: it changes exactly when the answer does, across restarts too.

use relay_domain::Sub;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::watch;

/// The revision of an answer: 16 hexadecimal characters of a hash of its bytes.
pub(crate) fn revision(body: &[u8]) -> String {
    use std::hash::{BuildHasher as _, BuildHasherDefault, DefaultHasher};
    let hash = BuildHasherDefault::<DefaultHasher>::default().hash_one(body);
    format!("{hash:016x}")
}

/// An account's channel and how many requests hold it.
struct Held {
    tell: watch::Sender<()>,
    holders: usize,
}

type All = Arc<Mutex<BTreeMap<Sub, Held>>>;

/// The accounts' held requests.
pub(crate) struct Watches {
    all: All,
    most: usize,
}

impl Watches {
    /// None held, at most `most` an account.
    pub(crate) fn new(most: usize) -> Self {
        Self {
            all: Arc::default(),
            most,
        }
    }

    /// A place for a request of `account` to wait in, subscribed now so no change after it is
    /// missed; none at the account's bound.
    pub(crate) fn hold(&self, account: &Sub) -> Option<Holder> {
        if self.most == 0 {
            return None;
        }
        let mut all = lock(&self.all);
        let held = all.entry(account.clone()).or_insert_with(|| Held {
            tell: watch::Sender::new(()),
            holders: 0,
        });
        if held.holders >= self.most {
            return None;
        }
        held.holders += 1;
        Some(Holder {
            rx: held.tell.subscribe(),
            account: account.clone(),
            all: Arc::clone(&self.all),
        })
    }

    /// The account's computers changed: its holders wake.
    pub(crate) fn changed(&self, account: &Sub) {
        if let Some(held) = lock(&self.all).get(account) {
            held.tell.send_replace(());
        }
    }

    /// How many requests are held, over every account.
    pub(crate) fn held(&self) -> usize {
        lock(&self.all).values().map(|h| h.holders).sum()
    }

    /// How many accounts hold a request.
    #[cfg(test)]
    pub(crate) fn accounts(&self) -> usize {
        lock(&self.all).len()
    }
}

/// One held request's place.
pub(crate) struct Holder {
    rx: watch::Receiver<()>,
    account: Sub,
    all: All,
}

impl Holder {
    /// Resolves when the account's computers change after the place was taken, or after the last
    /// wake this holder saw. Whether the channel still stands (it does while this holder lives).
    pub(crate) async fn changed(&mut self) -> bool {
        self.rx.changed().await.is_ok()
    }
}

impl Drop for Holder {
    fn drop(&mut self) {
        let mut all = lock(&self.all);
        if let Some(held) = all.get_mut(&self.account) {
            held.holders = held.holders.saturating_sub(1);
            if held.holders == 0 {
                all.remove(&self.account);
            }
        }
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "watches_tests.rs"]
mod tests;
