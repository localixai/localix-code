//! One socket's watch on its device's fate and, for a page socket, its own grant's fate: what
//! ends the socket (its grant revoked, its device removed from the trust log, or its deadline),
//! waited for on the one moment it names (LS-EVT-1). Dropping the last watch of a key lets its
//! entry go.

use super::{DeviceKey, DeviceState, Entry, GrantKey, GrantState, State, lock};
use crate::relay::Relay;
use crate::socket::until;
use relay_domain::{Close, Moment, Span};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

/// One socket's watch on its device's fate and, for a page socket, its own grant's fate.
pub(crate) struct Watch {
    pub(super) device_rx: watch::Receiver<DeviceState>,
    pub(super) grant_rx: Option<watch::Receiver<GrantState>>,
    pub(super) removals: u64,
    /// Whether a removal from the trust log ends the socket.
    pub(super) heeds_log: bool,
    pub(super) own_exp: Option<u64>,
    pub(super) device_key: DeviceKey,
    pub(super) grant_key: Option<GrantKey>,
    pub(super) fates: Arc<Mutex<State>>,
}

impl Watch {
    /// The same watch, for a socket the trust log did not admit: a removal from the log no
    /// longer ends it; its deadline and grant revocation still do.
    pub(crate) fn heeding(mut self, log: bool) -> Self {
        self.heeds_log = log;
        self
    }

    /// Resolves when the socket's grant is revoked (`4401 token`), its device is removed (`4410`),
    /// or its deadline comes (`4401 expired`). Cancel-safe.
    pub(crate) async fn ended(&mut self, relay: &Relay) -> Close {
        loop {
            let device = *self.device_rx.borrow_and_update();
            let grant = self
                .grant_rx
                .as_mut()
                .map_or_default(|rx| *rx.borrow_and_update());
            if grant.revoked {
                return Close::Token;
            }
            if self.heeds_log && device.removals != self.removals {
                return Close::Removed;
            }
            let exp = deadline(device, grant.renewed, self.own_exp);
            let due = exp.map(|e| moment_of(relay, e));
            if let Some(close) =
                wait_change_or_deadline(relay, &mut self.device_rx, self.grant_rx.as_mut(), due)
                    .await
                && (close != Close::Expired || self.still_current(exp))
            {
                return close;
            }
        }
    }

    /// What ends the socket now, its deadline aside: its grant revoked (`4401 token`) or its
    /// device removed from the log (`4410`).
    pub(crate) fn verdict(&mut self) -> Option<Close> {
        let device = *self.device_rx.borrow_and_update();
        let revoked = self
            .grant_rx
            .as_mut()
            .is_some_and(|rx| rx.borrow_and_update().revoked);
        if revoked {
            Some(Close::Token)
        } else if self.heeds_log && device.removals != self.removals {
            Some(Close::Removed)
        } else {
            None
        }
    }

    /// The socket's deadline, as a moment of the relay's clock; none for a guest's.
    pub(crate) fn due(&self, relay: &Relay) -> Option<Moment> {
        let device = *self.device_rx.borrow();
        let renewed = self.grant_rx.as_ref().and_then(|rx| rx.borrow().renewed);
        deadline(device, renewed, self.own_exp).map(|exp| moment_of(relay, exp))
    }

    /// Resolves when the device's or the grant's state changes, never on its own and never on
    /// time: a hot loop keeps this one wait across its frames and reads [`Self::verdict`] and
    /// [`Self::due`] again once it resolves. Cancel-safe.
    pub(crate) async fn changed(&mut self) {
        let changed = tokio::select! {
            r = self.device_rx.changed() => r.is_ok(),
            r = wait_grant(self.grant_rx.as_mut()) => r.is_ok(),
        };
        if !changed {
            // The fates outlive every watch; a closed channel never changes again.
            std::future::pending::<()>().await;
        }
    }

    fn still_current(&mut self, expected_exp: Option<u64>) -> bool {
        let device = *self.device_rx.borrow_and_update();
        let grant = self
            .grant_rx
            .as_mut()
            .map_or_default(|rx| *rx.borrow_and_update());
        if grant.revoked || (self.heeds_log && device.removals != self.removals) {
            return false;
        }
        deadline(device, grant.renewed, self.own_exp) == expected_exp
    }

    /// Whether the device was removed since the watch began.
    pub(crate) fn removed(&self) -> bool {
        self.heeds_log && self.device_rx.borrow().removals != self.removals
    }

    /// Resolves once the socket's grant is revoked (never resolves for non-grant sockets).
    pub(crate) async fn wait_revoked(&mut self) {
        let Some(rx) = self.grant_rx.as_mut() else {
            return std::future::pending().await;
        };
        loop {
            if rx.borrow_and_update().revoked {
                return;
            }
            if rx.changed().await.is_err() {
                return std::future::pending().await;
            }
        }
    }
}

async fn wait_change_or_deadline(
    relay: &Relay,
    device_rx: &mut watch::Receiver<DeviceState>,
    grant_rx: Option<&mut watch::Receiver<GrantState>>,
    due: Option<Moment>,
) -> Option<Close> {
    let changed = tokio::select! {
        r = device_rx.changed() => Some(r.is_ok()),
        r = wait_grant(grant_rx) => Some(r.is_ok()),
        () = wait_deadline(relay, due) => None,
    };
    match changed {
        None => Some(Close::Expired),
        Some(true) => None,
        Some(false) => {
            wait_deadline(relay, due).await;
            Some(Close::Expired)
        }
    }
}

async fn wait_grant(
    grant_rx: Option<&mut watch::Receiver<GrantState>>,
) -> Result<(), watch::error::RecvError> {
    match grant_rx {
        Some(rx) => rx.changed().await,
        None => std::future::pending().await,
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        let mut state = lock(&self.fates);
        release_entry(&mut state.devices, &self.device_key);
        if let Some(ref key) = self.grant_key {
            release_entry(&mut state.grants, key);
        }
    }
}

fn release_entry<K: Ord, T>(map: &mut BTreeMap<K, Entry<T>>, key: &K) {
    let remove = map.get_mut(key).is_some_and(|entry| {
        entry.refs = entry.refs.saturating_sub(1);
        entry.refs == 0
    });
    if remove {
        map.remove(key);
    }
}

async fn wait_deadline(relay: &Relay, deadline: Option<Moment>) {
    match deadline {
        Some(moment) => until(relay.ticks.as_ref(), moment).await,
        None => std::future::pending().await,
    }
}

fn moment_of(relay: &Relay, exp: u64) -> Moment {
    let left = exp.saturating_sub(relay.clock.now().secs());
    relay.ticks.now().after(Span::from_secs(left))
}

fn deadline(device: DeviceState, renewed: Option<u64>, own_exp: Option<u64>) -> Option<u64> {
    device.link.map_or_else(
        || match (renewed, own_exp) {
            (Some(r), Some(o)) => Some(r.max(o)),
            (Some(r), None) => Some(r),
            (None, Some(o)) => Some(o),
            (None, None) => None,
        },
        |(_, exp)| Some(exp),
    )
}
