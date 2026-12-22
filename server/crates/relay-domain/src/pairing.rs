//! Guests (docs/RELAY.md, "Guests"): a device outside the account holds no token, so the relay
//! routes it by what a machine said on its link. While a machine holds an invite it names the
//! invite's nameplate, until a moment; a guest's socket on that nameplate takes it (a code pairs
//! once) and is routed to that machine. A guest that paired before reaches the machine by its
//! device id. Either way the machine's handshake is the guest's whole admission: the relay never
//! learns more than the nameplate. A guest's streams count under a key of its address on that
//! machine, as a device's count under its own, so the limits hold for guests too; and since anyone may dial as a
//! guest, a machine's last places are kept for the devices of its account.

use crate::{DeviceId, Handles, Moment, Party, Refused, Registry, Route, StreamId};
use alloc::string::String;

/// The most nameplates one machine's link holds at once; one more is not held.
pub const NAMEPLATES_MOST: usize = 16;

/// An invite's nameplate: 32 lowercase hexadecimal digits, the public half of a pairing code.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Nameplate(String);

impl Nameplate {
    /// `text` when it is 32 lowercase hexadecimal digits.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let hex = |b: u8| b.is_ascii_digit() || (b'a'..=b'f').contains(&b);
        (text.len() == 32 && text.bytes().all(hex)).then(|| Self(text.into()))
    }

    /// The nameplate as it travels.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// An invite a machine's link holds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Held {
    pub(crate) device: DeviceId,
    pub(crate) until: Moment,
}

impl<H: Handles> Registry<H> {
    /// `device`'s link holds an invite under `nameplate` until `until`; whether it is held. A
    /// device with no link, one at its most nameplates, or a nameplate already live on another
    /// device holds none; one held already by `device` is held again with the new moment. What
    /// `device` held that has passed at `now` goes first in O(`NAMEPLATES_MOST`).
    pub fn hold(
        &mut self,
        device: &DeviceId,
        nameplate: Nameplate,
        (until, now): (Moment, Moment),
    ) -> bool {
        if let Some(held) = self.nameplates.get(&nameplate)
            && held.device != *device
        {
            if !held.until.has_passed(now) {
                return false;
            }
            self.take_nameplate(&nameplate, now);
        }
        let Some(machine) = self.machines.get_mut(device) else {
            return false;
        };
        machine.nameplates.retain(|passed, until| {
            let live = !until.has_passed(now);
            if !live {
                self.nameplates.remove(passed);
            }
            live
        });
        let again = machine.nameplates.contains_key(&nameplate);
        if !again && machine.nameplates.len() >= NAMEPLATES_MOST {
            return false;
        }
        machine.nameplates.insert(nameplate.clone(), until);
        self.nameplates.insert(
            nameplate,
            Held {
                device: device.clone(),
                until,
            },
        );
        true
    }

    /// `device` withdrew the invite under `nameplate`.
    pub fn withdraw(&mut self, device: &DeviceId, nameplate: &Nameplate) {
        if self
            .nameplates
            .get(nameplate)
            .is_some_and(|h| h.device == *device)
        {
            self.nameplates.remove(nameplate);
            if let Some(machine) = self.machines.get_mut(device) {
                machine.nameplates.remove(nameplate);
            }
        }
    }

    /// The machine whose link holds `nameplate` at `now`, the nameplate taken: no second socket
    /// is routed on it.
    pub fn take_nameplate(&mut self, nameplate: &Nameplate, now: Moment) -> Option<DeviceId> {
        let held = self.nameplates.remove(nameplate)?;
        if let Some(machine) = self.machines.get_mut(&held.device) {
            machine.nameplates.remove(nameplate);
        }
        let live = !held.until.has_passed(now) && self.machines.contains_key(&held.device);
        live.then_some(held.device)
    }

    /// A guest's stream `id` to `machine`, counted under `guest` until `release`. A guest is taken
    /// only while the machine holds fewer streams than its most less a quarter, so that quarter
    /// always waits for its account.
    ///
    /// # Errors
    /// `Offline` for a machine not on its link; `Limited` for a guest at its most streams, or a
    /// machine that has only its account's places left.
    pub fn connect_guest(
        &mut self,
        machine: &DeviceId,
        guest: &DeviceId,
        id: StreamId,
        deliver: H::Deliver,
    ) -> Result<Route<H>, Refused> {
        let account = self
            .machines
            .get(machine)
            .ok_or(Refused::Offline)?
            .account
            .clone();
        let most = self.limits.streams_per_device;
        let open_to_guests = most.saturating_sub((most / 4).max(1)).max(1);
        let served = Party::Member(account.clone(), machine.clone());
        if self.streams_of(&served) >= open_to_guests {
            return Err(Refused::Limited);
        }
        let guest = Party::Guest(guest.clone());
        self.pair(&account, (machine, &guest), id, deliver)
    }

    /// The account of `machine`, while it holds a link.
    #[must_use]
    pub fn account_of(&self, machine: &DeviceId) -> Option<&crate::Sub> {
        self.machines.get(machine).map(|m| &m.account)
    }
}

#[cfg(test)]
#[path = "pairing_tests.rs"]
mod tests;
