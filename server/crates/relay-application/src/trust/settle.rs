//! What a write to a trust log came to (docs/RELAY.md, "Trust log"): taken, and the state in memory
//! moved forward; or lost to another entry at its place, and answered with the tip it missed, read
//! on from the state the entry was checked against. An answer the store did not give says nothing of
//! the write: the log is read back for the entry, and while that fails or does not show it the
//! write is in doubt, and the next state built says what it removed. Such a write may come to the
//! log later still, after that state was built: the entry that then loses to it says what it removed.

use super::{NotTaken, Taken, TrustLog, conflict};
use crate::StoreDown;
use crate::ports::Appended;
use relay_domain::{Change, DeviceId, Entry, LogState, Sub};
use std::sync::Arc;

impl TrustLog {
    /// What a write of `after` over `before` came to: taken, the tip it missed, or not known.
    pub(super) async fn settle(
        &self,
        account: &Sub,
        appended: Result<Appended, StoreDown>,
        (before, after): (&LogState, LogState),
        change: Change,
    ) -> Result<Taken, NotTaken> {
        match appended {
            Ok(Appended::Written) => {
                let state = Arc::new(after);
                self.cache().written(account, &state);
                Ok(Taken { state, change })
            }
            Ok(Appended::Taken) => {
                let Ok(fresh) = self.caught_up(account, before).await else {
                    // The log has an entry the kept state may lack.
                    self.cache().forget(account);
                    return Err(NotTaken::Down);
                };
                if fresh.head() != before.head() {
                    // An entry missed may be one answered as down, whose removal nobody followed;
                    // following one again changes nothing.
                    self.cache().missed(account, before);
                }
                Err(conflict(&fresh))
            }
            Err(StoreDown) => {
                // The state from before the entry admits nobody while the log is read back.
                self.cache().forget(account);
                if let Ok(true) = self.holds(account, &after).await {
                    // A reader may have kept the state from before the entry meanwhile.
                    let state = Arc::new(after);
                    self.cache().written(account, &state);
                    return Ok(Taken { state, change });
                }
                self.cache().doubt(account, before);
                Err(NotTaken::Down)
            }
        }
    }

    /// What came of a write to `account`'s log that was in doubt, or of the entries a lost write
    /// missed, once a state was built since: that state, and the devices the log held before and no
    /// longer does. Told once; the caller does for each what follows a removal.
    #[must_use]
    pub fn settled(&self, account: &Sub) -> Option<(Arc<LogState>, Vec<DeviceId>)> {
        self.cache().cleared(account)
    }

    /// The log as the store has it now, read on from `before`; whole again when the store does not
    /// hold `before`'s last entry, whose state in memory is then dropped.
    async fn caught_up(
        &self,
        account: &Sub,
        before: &LogState,
    ) -> Result<Arc<LogState>, StoreDown> {
        if self.holds(account, before).await? {
            return self.build_from(account, before.clone()).await;
        }
        self.cache().forget(account);
        self.build(account).await
    }

    /// Whether the store's log holds `state`'s last entry at its place; an empty log's always.
    async fn holds(&self, account: &Sub, state: &LogState) -> Result<bool, StoreDown> {
        let Some(after) = state.seq().checked_sub(1) else {
            return Ok(true);
        };
        let entries = self.store.entries(account, after, 1).await?;
        let last = entries.first().and_then(|bytes| Entry::parse(bytes).ok());
        Ok(last.is_some_and(|entry| entry.hash(self.crypto.as_ref()) == *state.head()))
    }
}

#[cfg(test)]
#[path = "settle_tests.rs"]
mod tests;
