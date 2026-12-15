//! The pairing of a client's stream with a machine's (docs/RELAY.md, "Streams"). A client that
//! asks for a machine of its own account that is on the link gets the machine's spare when one
//! waits, or else the machine's link to send `{"open":"<id>"}` on, while the registry keeps where
//! to hand the stream the machine dials for that id. Anything else is `4404 offline`, the same
//! for a machine that is away and one of another account. Each device, machine or client, holds
//! at most `streams_per_device` streams; a pairing counts on both and is released once, when it
//! ends, whichever way it ended.

use crate::Sub;
use crate::{DeviceId, Handles, Registry, StreamId};
use alloc::vec::Vec;

/// Where a client's stream goes.
pub enum Route<H: Handles> {
    /// The machine's spare, which takes the client's socket at once.
    Spare(H::Spare),
    /// The machine's link, to send `open` on; its dialled stream comes to the client's deliver.
    Open(H::Link),
}

/// Why a stream or a link is not taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    /// No machine of this account by that id is on the link (`4404`).
    Offline,
    /// A device's streams or an account's machines are at their limit (`4429`).
    Limited,
}

impl<H: Handles> Registry<H> {
    /// `client` of `account` asks for a stream `id` to `machine`. On success it is counted on both
    /// devices until `release`.
    ///
    /// # Errors
    /// `Offline` for a machine that is away or another account's; `Limited` for a device at its
    /// most streams.
    pub fn connect(
        &mut self,
        account: &Sub,
        (machine, client): (&DeviceId, &DeviceId),
        id: StreamId,
        deliver: H::Deliver,
    ) -> Result<Route<H>, Refused> {
        let most = self.limits.streams_per_device;
        let over =
            |device: &DeviceId, adding: u32| self.streams_of(device).saturating_add(adding) > most;
        let mine = self
            .machines
            .get(machine)
            .is_some_and(|m| m.account == *account);
        if !mine {
            return Err(Refused::Offline);
        }
        let both = if machine == client { 2 } else { 1 };
        if over(machine, both) || over(client, 1) {
            return Err(Refused::Limited);
        }
        let entry = self.machines.get_mut(machine).ok_or(Refused::Offline)?;
        let route = if let Some((_, spare)) = entry.spare.take() {
            Route::Spare(spare)
        } else {
            entry.pending.insert(id, deliver);
            Route::Open(entry.link.clone())
        };
        self.add(machine);
        self.add(client);
        Ok(route)
    }

    /// `machine` dialled the stream `id`: where it goes, when that is one of its pending streams.
    pub fn claim(&mut self, machine: &DeviceId, id: &StreamId) -> Option<H::Deliver> {
        self.machines.get_mut(machine)?.pending.remove(id)
    }

    /// The client waiting for `id` gave up; whether it was still pending.
    pub fn abandon(&mut self, machine: &DeviceId, id: &StreamId) -> bool {
        self.machines
            .get_mut(machine)
            .and_then(|m| m.pending.remove(id))
            .is_some()
    }

    /// A pairing of `machine` and `client` ended. The devices that now hold no stream are named,
    /// so their budgets may go.
    pub fn release(&mut self, machine: &DeviceId, client: &DeviceId) -> Vec<DeviceId> {
        self.lose(machine);
        self.lose(client);
        let idle = |d: &&DeviceId| self.streams_of(d) == 0;
        let mut out: Vec<DeviceId> = [machine, client]
            .into_iter()
            .filter(idle)
            .cloned()
            .collect();
        out.dedup();
        out
    }

    /// The streams `device` holds.
    #[must_use]
    pub fn streams_of(&self, device: &DeviceId) -> u32 {
        self.streams.get(device).copied().unwrap_or(0)
    }

    /// One more stream on `device`.
    fn add(&mut self, device: &DeviceId) {
        let next = self.streams_of(device).saturating_add(1);
        self.streams.insert(device.clone(), next);
    }

    /// One stream fewer on `device`; an entry at zero goes.
    fn lose(&mut self, device: &DeviceId) {
        match self.streams_of(device).saturating_sub(1) {
            0 => self.streams.remove(device),
            next => self.streams.insert(device.clone(), next),
        };
    }
}

#[cfg(test)]
#[path = "streams_tests.rs"]
mod tests;
