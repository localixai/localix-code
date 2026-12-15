//! A device's fate, shared by all its sockets (docs/RELAY.md, "Token renewal", "Trust log"): how
//! often the trust log removed it, and the `exp` of its link's latest token. Each socket watches
//! its device's fate in its own task: a removal ends it `4410`; its deadline, the link's `exp`
//! while the device holds a link and its own token's `exp` otherwise, ends it `4401 expired`.
//! A deadline is one timer per socket on the moment it names, never a sweep (LS-EVT-1). A
//! device's entry goes when its last socket does.

use crate::relay::Relay;
use crate::socket::until;
use relay_domain::Sub;
use relay_domain::{Close, ConnId, DeviceId, Moment, Span};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::watch;

/// What every socket of a device watches.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Fate {
    /// How many times the trust log removed the device.
    removals: u64,
    /// The device's link and the `exp` of its latest token.
    link: Option<(ConnId, u64)>,
}

type Key = (Sub, DeviceId);

/// The fates of the devices with a socket open.
#[derive(Default)]
pub(crate) struct Fates(Arc<Mutex<BTreeMap<Key, watch::Sender<Fate>>>>);

impl Fates {
    /// A watch on `device`'s fate for a socket admitted by a token expiring at `own_exp`.
    pub(crate) fn watch(&self, account: &Sub, device: &DeviceId, own_exp: u64) -> Watch {
        let key = (account.clone(), device.clone());
        let mut all = self.all();
        let sender = all
            .entry(key.clone())
            .or_insert_with(|| watch::Sender::new(Fate::default()));
        let rx = sender.subscribe();
        let removals = rx.borrow().removals;
        Watch {
            rx,
            removals,
            own_exp,
            key,
            fates: Arc::clone(&self.0),
        }
    }

    /// The trust log removed `device`: every socket of it ends.
    pub(crate) fn remove(&self, account: &Sub, device: &DeviceId) {
        if let Some(sender) = self.all().get(&(account.clone(), device.clone())) {
            sender.send_modify(|fate| fate.removals = fate.removals.wrapping_add(1));
        }
    }

    /// `conn` is `device`'s link now, with a token expiring at `exp`.
    pub(crate) fn linked(&self, account: &Sub, device: &DeviceId, conn: ConnId, exp: u64) {
        if let Some(sender) = self.all().get(&(account.clone(), device.clone())) {
            sender.send_modify(|fate| fate.link = Some((conn, exp)));
        }
    }

    /// The link `conn` of `device` ended; a newer link keeps its own.
    pub(crate) fn unlinked(&self, account: &Sub, device: &DeviceId, conn: ConnId) {
        if let Some(sender) = self.all().get(&(account.clone(), device.clone())) {
            sender.send_if_modified(|fate| {
                let current = fate.link.is_some_and(|(c, _)| c == conn);
                if current {
                    fate.link = None;
                }
                current
            });
        }
    }

    fn all(&self) -> MutexGuard<'_, BTreeMap<Key, watch::Sender<Fate>>> {
        lock(&self.0)
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One socket's watch on its device's fate.
pub(crate) struct Watch {
    rx: watch::Receiver<Fate>,
    removals: u64,
    own_exp: u64,
    key: Key,
    fates: Arc<Mutex<BTreeMap<Key, watch::Sender<Fate>>>>,
}

impl Watch {
    /// Resolves when the socket's device is removed (`4410`) or its deadline comes (`4401`).
    /// Cancel-safe: dropped and called again, it waits for the same thing.
    pub(crate) async fn ended(&mut self, relay: &Relay) -> Close {
        loop {
            let fate = *self.rx.borrow_and_update();
            if fate.removals != self.removals {
                return Close::Removed;
            }
            let exp = fate.link.map_or(self.own_exp, |(_, exp)| exp);
            let deadline = moment_of(relay, exp);
            tokio::select! {
                changed = self.rx.changed() => {
                    // The fate outlives every watch; were it gone, only the deadline is left.
                    if changed.is_err() {
                        until(relay.ticks.as_ref(), deadline).await;
                        return Close::Expired;
                    }
                }
                () = until(relay.ticks.as_ref(), deadline) => return Close::Expired,
            }
        }
    }

    /// Whether the device was removed since the watch began: what a socket a link's end let go
    /// asks first, since a removal ends the link before the socket's own watch is polled.
    pub(crate) fn removed(&self) -> bool {
        self.rx.borrow().removals != self.removals
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        let mut all = lock(&self.fates);
        // This watch is still counted while it drops: the entry goes with the last one.
        if all
            .get(&self.key)
            .is_some_and(|sender| sender.receiver_count() <= 1)
        {
            all.remove(&self.key);
        }
    }
}

/// The moment of the relay's clock at the wall clock's `exp`, never earlier.
fn moment_of(relay: &Relay, exp: u64) -> Moment {
    let left = exp.saturating_sub(relay.clock.now().secs());
    relay.ticks.now().after(Span::from_secs(left))
}
