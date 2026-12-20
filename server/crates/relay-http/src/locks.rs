//! Per-account async locks: a link's row upserted and a computer taken off the list are one step
//! each for an account, so a link that opens while its computer is being forgotten either makes the
//! forget answer `409` or writes its row after the delete, never lost between the two.

use relay_domain::Sub;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError, Weak};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

/// When the map grows past this, entries no task holds are swept on the next insert.
const SWEEP_AT: usize = 1024;

/// The locks, made on first use and gone once nobody holds one.
#[derive(Default)]
pub(crate) struct AccountLocks(Mutex<BTreeMap<Sub, Weak<AsyncMutex<()>>>>);

impl AccountLocks {
    /// Waits for `account`'s lock and holds it until the guard drops.
    pub(crate) async fn hold(&self, account: &Sub) -> OwnedMutexGuard<()> {
        let lock = {
            let mut all = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(lock) = all.get(account).and_then(Weak::upgrade) {
                lock
            } else {
                if all.len() >= SWEEP_AT {
                    all.retain(|_, weak| weak.strong_count() > 0);
                }
                let lock = Arc::new(AsyncMutex::new(()));
                all.insert(account.clone(), Arc::downgrade(&lock));
                lock
            }
        };
        lock.lock_owned().await
    }
}
