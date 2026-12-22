//! The pages' enrolment sockets (docs/RELAY.md, "Pages", "Limits"): one per device, a newer one in
//! the older's place, and those of at most so many devices of one account at once, so one
//! account's pages never take the places every account shares. Dropping a socket's sender is how
//! its task learns it was replaced (`page_enroll.rs`).

use crate::relay::LinkCmd;
use relay_domain::{Close, ConnId, DeviceId, Sub};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tokio::sync::mpsc;

/// One device's socket: the account it enrols in, which socket it is, and where its steps go.
struct Held {
    account: Sub,
    conn: ConnId,
    tx: mpsc::Sender<LinkCmd>,
}

/// The sockets by device, and each account's devices among them.
#[derive(Default)]
struct Book {
    sockets: BTreeMap<DeviceId, Held>,
    accounts: BTreeMap<Sub, BTreeSet<DeviceId>>,
}

impl Book {
    /// How many devices of `account` but `device` hold a socket.
    fn others(&self, account: &Sub, device: &DeviceId) -> usize {
        let held = self.accounts.get(account).map_or(0, BTreeSet::len);
        let mine = self.sockets.get(device);
        held.saturating_sub(usize::from(mine.is_some_and(|h| h.account == *account)))
    }

    fn put(&mut self, device: &DeviceId, held: Held) {
        self.take(device);
        let mine = self.accounts.entry(held.account.clone()).or_default();
        mine.insert(device.clone());
        self.sockets.insert(device.clone(), held);
    }

    fn take(&mut self, device: &DeviceId) {
        let Some(gone) = self.sockets.remove(device) else {
            return;
        };
        if let Some(mine) = self.accounts.get_mut(&gone.account) {
            mine.remove(device);
            if mine.is_empty() {
                self.accounts.remove(&gone.account);
            }
        }
    }
}

/// The pages' enrolment sockets.
pub(crate) struct PageSockets {
    /// The most devices of one account with a socket at once.
    most: usize,
    book: Mutex<Book>,
}

impl PageSockets {
    /// No sockets yet; an account may hold those of `most` devices.
    pub(crate) fn new(most: u32) -> Self {
        Self {
            most: usize::try_from(most).unwrap_or(usize::MAX),
            book: Mutex::default(),
        }
    }

    /// Where the steps for `device`'s page go, while its socket is open.
    pub(crate) fn of(&self, device: &DeviceId) -> Option<mpsc::Sender<LinkCmd>> {
        self.book().sockets.get(device).map(|held| held.tx.clone())
    }

    /// Holds the socket `conn` of `account`'s `device`, whose steps go to `tx`, in the place of an
    /// older one of the device.
    ///
    /// # Errors
    /// `Limited` when `most` other devices of the account hold one.
    pub(crate) fn hold(
        &self,
        (account, device): (&Sub, &DeviceId),
        conn: ConnId,
        tx: mpsc::Sender<LinkCmd>,
    ) -> Result<(), Close> {
        let mut book = self.book();
        if book.others(account, device) >= self.most {
            return Err(Close::Limited);
        }
        let account = account.clone();
        book.put(device, Held { account, conn, tx });
        Ok(())
    }

    /// The socket `conn` of `device` ended; a newer one keeps its place.
    pub(crate) fn leave(&self, device: &DeviceId, conn: ConnId) {
        let mut book = self.book();
        if book.sockets.get(device).is_some_and(|h| h.conn == conn) {
            book.take(device);
        }
    }

    fn book(&self) -> MutexGuard<'_, Book> {
        self.book.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
#[path = "page_sockets_tests.rs"]
mod tests;
