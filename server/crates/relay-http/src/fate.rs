//! A device's fate, shared by all its sockets (docs/RELAY.md, "Token renewal", "Trust log"): how
//! often the trust log removed it, and the `exp` of its link's latest token. Each socket watches
//! its device's fate in its own task: a removal ends it `4410`; its deadline, the link's `exp`
//! while the device holds a link and its own token's `exp` otherwise, ends it `4401 expired`; a
//! page's device, which holds no link, has its sockets' deadline moved by `POST /v1/renew`, only
//! by a token of the grant (`gid`) its sockets were opened under.
//! A socket the log did not admit (of a machine that admits by the account) heeds no removal.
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
    /// The `exp` a renewal moved the device's link-less sockets to (a page's).
    renewed: Option<u64>,
    /// The grant a page's sockets of the device were opened under, as its SHA-256 digest.
    grant: Option<[u8; 32]>,
}

/// A renewal by a token of a grant other than the device's sockets'.
#[derive(Debug)]
pub(crate) struct OtherGrant;

impl Fate {
    /// When a socket admitted by a token ending at `own_exp` ends: with the link's latest token
    /// while the device holds one, else at the later of its own token's end and a renewal's;
    /// `None` for a guest socket with no token expiry.
    fn deadline(self, own_exp: Option<u64>) -> Option<u64> {
        self.link.map_or_else(
            || match (self.renewed, own_exp) {
                (Some(r), Some(o)) => Some(r.max(o)),
                (Some(r), None) => Some(r),
                (None, Some(o)) => Some(o),
                (None, None) => None,
            },
            |(_, exp)| Some(exp),
        )
    }
}

type Key = (Sub, DeviceId);

/// The fates of the devices with a socket open.
#[derive(Default)]
pub(crate) struct Fates(Arc<Mutex<BTreeMap<Key, watch::Sender<Fate>>>>);

impl Fates {
    /// A watch on `device`'s fate for a socket admitted by a token expiring at `own_exp` (`None`
    /// for a guest with no token expiry).
    pub(crate) fn watch(&self, account: &Sub, device: &DeviceId, own_exp: Option<u64>) -> Watch {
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
            heeds_log: true,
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

    /// A renewal for `device` by a token of `grant` (SHA-256 digest) expiring at `exp`: its
    /// sockets that hold no link end then. Whether any socket of it is open now.
    ///
    /// # Errors
    /// `OtherGrant` when its sockets were opened under another grant: nothing moves.
    pub(crate) fn renewed(
        &self,
        account: &Sub,
        device: &DeviceId,
        (exp, grant): (u64, Option<[u8; 32]>),
    ) -> Result<bool, OtherGrant> {
        let all = self.all();
        let Some(sender) = all.get(&(account.clone(), device.clone())) else {
            return Ok(false);
        };
        let held = sender.borrow().grant;
        if held.is_some() && held != grant {
            return Err(OtherGrant);
        }
        sender.send_modify(|fate| fate.renewed = Some(exp));
        Ok(true)
    }

    /// A page's socket of `device` opened under `grant` (SHA-256 digest), admitted by a token
    /// expiring at `own_exp`: a watch held while it lives, and the grant its renewals must be of.
    pub(crate) fn granted(
        &self,
        account: &Sub,
        device: &DeviceId,
        (own_exp, grant): (u64, [u8; 32]),
    ) -> Watch {
        let watch = self.watch(account, device, Some(own_exp));
        if let Some(sender) = self.all().get(&watch.key) {
            sender.send_modify(|fate| fate.grant = Some(grant));
        }
        watch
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
    /// Whether a removal from the trust log ends the socket: not for a socket of a machine that
    /// admits by the account, nor of a stream to one (docs/RELAY.md, "Admission by the account").
    heeds_log: bool,
    own_exp: Option<u64>,
    key: Key,
    fates: Arc<Mutex<BTreeMap<Key, watch::Sender<Fate>>>>,
}

impl Watch {
    /// The same watch, for a socket the trust log did not admit: a removal from the log no
    /// longer ends it; its deadline still does.
    pub(crate) fn heeding(mut self, log: bool) -> Self {
        self.heeds_log = log;
        self
    }

    /// Resolves when the socket's device is removed (`4410`) or its deadline comes (`4401`).
    /// Cancel-safe: dropped and called again, it waits for the same thing.
    pub(crate) async fn ended(&mut self, relay: &Relay) -> Close {
        loop {
            let fate = *self.rx.borrow_and_update();
            if self.heeds_log && fate.removals != self.removals {
                return Close::Removed;
            }
            let deadline = fate.deadline(self.own_exp).map(|exp| moment_of(relay, exp));
            tokio::select! {
                changed = self.rx.changed() => {
                    // The fate outlives every watch; were it gone, only the deadline is left.
                    if changed.is_err() {
                        wait_deadline(relay, deadline).await;
                        return Close::Expired;
                    }
                }
                () = wait_deadline(relay, deadline) => return Close::Expired,
            }
        }
    }

    /// Whether the device was removed since the watch began: what a socket a link's end let go
    /// asks first, since a removal ends the link before the socket's own watch is polled.
    pub(crate) fn removed(&self) -> bool {
        self.heeds_log && self.rx.borrow().removals != self.removals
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

/// Waits for `deadline`, or forever when there is no token deadline (a guest).
async fn wait_deadline(relay: &Relay, deadline: Option<Moment>) {
    match deadline {
        Some(moment) => until(relay.ticks.as_ref(), moment).await,
        None => std::future::pending().await,
    }
}

/// The moment of the relay's clock at the wall clock's `exp`, never earlier.
fn moment_of(relay: &Relay, exp: u64) -> Moment {
    let left = exp.saturating_sub(relay.clock.now().secs());
    relay.ticks.now().after(Span::from_secs(left))
}
