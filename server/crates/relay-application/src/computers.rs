//! The account's computers (docs/RELAY.md, "Computers"): a row per machine, upserted from its
//! hello when its link opens (remote access on), its `seen` set when the link ends, both events of
//! the link's own life (LS-EVT-1); past the account's most rows, the oldest away gives way. A
//! bearer with no proof is known as a machine by its token's grant (`gid`), the grant its link
//! opened with: so the machine itself says its remote access was turned off or on, or that it
//! left. Time comes from the wall clock's port (LS-CORE-3).

use crate::Clock;
use crate::ports::{StoreDown, TrustStore};
use relay_domain::{Admission, Computer, DeviceId, Hello, Sub, gives_way};
use std::sync::Arc;

/// The account's computers over the store.
pub struct Computers {
    store: Arc<dyn TrustStore>,
    clock: Arc<dyn Clock>,
    most: usize,
}

impl Computers {
    /// Over `store`, the moments of `clock`, at most `most` rows an account.
    #[must_use]
    pub fn new(store: Arc<dyn TrustStore>, clock: Arc<dyn Clock>, most: u32) -> Self {
        let most = usize::try_from(most).unwrap_or(usize::MAX);
        Self { store, clock, most }
    }

    /// A link of `device` opened, having said `hello`, by a token of `grant`; `held` are the
    /// account's machines on their link now, whose rows never give way.
    ///
    /// # Errors
    /// `StoreDown`: nothing was written.
    pub async fn linked(
        &self,
        account: &Sub,
        device: &DeviceId,
        hello: &Hello,
        grant: Option<String>,
        held: &[DeviceId],
    ) -> Result<(), StoreDown> {
        let rows = self.store.computers(account).await?;
        let away = gives_way(&rows, device, held, self.most);
        let now = self.clock.now().secs();
        let row = Computer::linked(device.clone(), hello, grant, now);
        self.store.put_computer(account, &row, &away).await
    }

    /// The link of `device` ended: its row stays, seen now.
    ///
    /// # Errors
    /// `StoreDown`: nothing was written.
    pub async fn left(&self, account: &Sub, device: &DeviceId) -> Result<(), StoreDown> {
        let now = self.clock.now().secs();
        self.store.seen_computer(account, device, now).await
    }

    /// The computers of `account`.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn list(&self, account: &Sub) -> Result<Vec<Computer>, StoreDown> {
        self.store.computers(account).await
    }

    /// The computer whose link opened with a token of `grant`; none for a token without one.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn of_grant(
        &self,
        account: &Sub,
        grant: Option<&str>,
    ) -> Result<Option<Computer>, StoreDown> {
        let Some(grant) = grant else {
            return Ok(None);
        };
        let rows = self.store.computers(account).await?;
        Ok(rows.into_iter().find(|r| r.grant.as_deref() == Some(grant)))
    }

    /// The machine of `grant` says its remote access is `remote`; whether it has a row.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn switch(
        &self,
        account: &Sub,
        grant: Option<&str>,
        remote: bool,
    ) -> Result<bool, StoreDown> {
        match self.of_grant(account, grant).await? {
            Some(row) => {
                let found = self.store.remote_computer(account, &row.device, remote);
                found.await
            }
            None => Ok(false),
        }
    }

    /// The machine of `grant` signed out or was removed by its person: its row goes, if any.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn forget_self(&self, account: &Sub, grant: Option<&str>) -> Result<(), StoreDown> {
        match self.of_grant(account, grant).await? {
            Some(row) => self.store.drop_computer(account, &row.device).await,
            None => Ok(()),
        }
    }

    /// A person took `device` off the account's list.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn forget(&self, account: &Sub, device: &DeviceId) -> Result<(), StoreDown> {
        self.store.drop_computer(account, device).await
    }

    /// How `device` of `account` admits its clients, as its row says; none without a row.
    ///
    /// # Errors
    /// `StoreDown`.
    pub async fn admission_of(
        &self,
        account: &Sub,
        device: &DeviceId,
    ) -> Result<Option<Admission>, StoreDown> {
        let rows = self.store.computers(account).await?;
        Ok(rows
            .into_iter()
            .find(|r| r.device == *device)
            .map(|r| r.admission))
    }
}

#[cfg(test)]
#[path = "computers_tests.rs"]
mod tests;
