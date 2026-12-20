//! A device's fate and each page grant's fate, shared by their sockets (docs/RELAY.md, "Token
//! renewal", "Trust log"):
//! - Per `(Sub, DeviceId)`: how often the trust log removed the device, and the `exp` of its
//!   link's latest token.
//! - Per `(Sub, DeviceId, grant_digest)`: the `exp` a renewal moved that grant's sockets to, and
//!   whether the session behind that grant was revoked (`signout` / `backchannel`).
//!
//! Keeping grants apart from the device ensures a second sign-in in the same browser (same
//! `DeviceId`, new `gid`) never overwrites the first session's grant: renewing `G2` moves only
//! `G2`'s sockets, revoking `G1` ends only `G1`'s sockets (`4401 token`), and renewing with a
//! grant that holds no open socket while another grant does returns `OtherGrant` (`403 grant`).
//! Every deadline is one timer per socket on the moment it names, never a sweep (LS-EVT-1).

use relay_domain::{ConnId, DeviceId, Sub};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tokio::sync::watch;

mod ends;

pub(crate) use ends::Watch;

/// Device-level state watched by every socket of `(Sub, DeviceId)`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct DeviceState {
    /// How many times the trust log removed the device.
    removals: u64,
    /// The device's active link and the `exp` of its latest token.
    link: Option<(ConnId, u64)>,
}

/// Grant-level state watched by a page's sockets opened under `(Sub, DeviceId, grant_digest)`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct GrantState {
    /// The `exp` a renewal moved this grant's link-less sockets to.
    renewed: Option<u64>,
    /// Whether the session owning this grant was revoked.
    revoked: bool,
}

/// A renewal by a token of a grant other than the device's open page sockets'.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct OtherGrant;

type DeviceKey = (Sub, DeviceId);
type GrantKey = (Sub, DeviceId, Option<[u8; 32]>);

struct Entry<T> {
    tx: watch::Sender<T>,
    refs: usize,
}

impl<T: Default> Entry<T> {
    fn new() -> Self {
        Self {
            tx: watch::Sender::new(T::default()),
            refs: 0,
        }
    }
}

#[derive(Default)]
struct State {
    devices: BTreeMap<DeviceKey, Entry<DeviceState>>,
    grants: BTreeMap<GrantKey, Entry<GrantState>>,
}

/// The fates of the devices and page grants with an open socket.
#[derive(Default)]
pub(crate) struct Fates(Arc<Mutex<State>>);

impl Fates {
    /// A watch on `device`'s fate for a socket admitted by a token expiring at `own_exp` (`None`
    /// for a guest with no token expiry).
    pub(crate) fn watch(&self, account: &Sub, device: &DeviceId, own_exp: Option<u64>) -> Watch {
        let device_key = (account.clone(), device.clone());
        let mut state = self.lock();
        let (device_rx, removals) = subscribe_device(&mut state, &device_key);
        Watch {
            device_rx,
            grant_rx: None,
            removals,
            heeds_log: true,
            own_exp,
            device_key,
            grant_key: None,
            fates: Arc::clone(&self.0),
        }
    }

    /// A watch for a page's socket of `device` opened under `grant` (SHA-256 digest when present),
    /// admitted by a token expiring at `own_exp`. Never overwrites another grant's state on the
    /// same device.
    pub(crate) fn granted(
        &self,
        account: &Sub,
        device: &DeviceId,
        (own_exp, grant): (u64, Option<[u8; 32]>),
    ) -> Watch {
        let device_key = (account.clone(), device.clone());
        let grant_key = (account.clone(), device.clone(), grant);
        let mut state = self.lock();
        let (device_rx, removals) = subscribe_device(&mut state, &device_key);
        let grant_rx = {
            let entry = state
                .grants
                .entry(grant_key.clone())
                .or_insert_with(Entry::new);
            entry.refs += 1;
            entry.tx.subscribe()
        };
        Watch {
            device_rx,
            grant_rx: Some(grant_rx),
            removals,
            heeds_log: true,
            own_exp: Some(own_exp),
            device_key,
            grant_key: Some(grant_key),
            fates: Arc::clone(&self.0),
        }
    }

    /// The trust log removed `device`: every socket of it ends.
    pub(crate) fn remove(&self, account: &Sub, device: &DeviceId) {
        if let Some(entry) = self.lock().devices.get(&(account.clone(), device.clone())) {
            entry
                .tx
                .send_modify(|s| s.removals = s.removals.wrapping_add(1));
        }
    }

    /// A renewal for `device` by a token of `grant` (SHA-256 digest) expiring at `exp`: moves
    /// only sockets opened under `grant` (never shrinking an already extended deadline). Returns
    /// whether any socket of `grant` is open.
    ///
    /// # Errors
    /// `OtherGrant` when `device` has open page grant sockets, none of them matching `grant`.
    pub(crate) fn renewed(
        &self,
        account: &Sub,
        device: &DeviceId,
        (exp, grant): (u64, Option<[u8; 32]>),
    ) -> Result<bool, OtherGrant> {
        let state = self.lock();
        if let Some(entry) = state.grants.get(&(account.clone(), device.clone(), grant)) {
            entry
                .tx
                .send_modify(|s| s.renewed = Some(s.renewed.map_or(exp, |prev| prev.max(exp))));
            return Ok(true);
        }
        let has_other_grant = state
            .grants
            .keys()
            .any(|(sub, dev, g)| sub == account && dev == device && g.is_some());
        if has_other_grant {
            return Err(OtherGrant);
        }
        Ok(false)
    }

    /// Revokes every open page socket of `account` opened under `grant` (SHA-256 digest), or,
    /// for a session that named no grant, those opened under none: another session's sockets
    /// are never touched.
    pub(crate) fn revoke(&self, account: &Sub, grant: Option<&[u8; 32]>) -> usize {
        let state = self.lock();
        let mut count = 0;
        for ((sub, _, g), entry) in &state.grants {
            if sub == account && g.as_ref() == grant {
                entry.tx.send_modify(|s| s.revoked = true);
                count += 1;
            }
        }
        count
    }

    /// `conn` is `device`'s link now, with a token expiring at `exp`.
    pub(crate) fn linked(&self, account: &Sub, device: &DeviceId, conn: ConnId, exp: u64) {
        if let Some(entry) = self.lock().devices.get(&(account.clone(), device.clone())) {
            entry.tx.send_modify(|s| s.link = Some((conn, exp)));
        }
    }

    /// The link `conn` of `device` ended; a newer link keeps its own.
    pub(crate) fn unlinked(&self, account: &Sub, device: &DeviceId, conn: ConnId) {
        if let Some(entry) = self.lock().devices.get(&(account.clone(), device.clone())) {
            entry.tx.send_if_modified(|s| {
                let current = s.link.is_some_and(|(c, _)| c == conn);
                if current {
                    s.link = None;
                }
                current
            });
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        lock(&self.0)
    }
}

fn subscribe_device(state: &mut State, key: &DeviceKey) -> (watch::Receiver<DeviceState>, u64) {
    let entry = state.devices.entry(key.clone()).or_insert_with(Entry::new);
    entry.refs += 1;
    let rx = entry.tx.subscribe();
    let removals = rx.borrow().removals;
    (rx, removals)
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "fate_tests.rs"]
mod tests;
