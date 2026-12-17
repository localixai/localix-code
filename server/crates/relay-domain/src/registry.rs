//! Presence (docs/RELAY.md, "The link"): which machines of each account hold a link to the
//! relay, what each said in its `hello`, the spare stream each dialled ahead and the streams it
//! was asked to dial. A device holds one link: a newer one takes the older one's place, and the
//! older one is handed back to be closed `4409`. An account holds at most `machines_per_account`
//! links. What reaches a socket (a link's sender, a spare's, a waiting client's) is the adapter's
//! own type, named by `Handles`, so these rules hold no socket and run in a test as plain values.

use crate::Sub;
use crate::pairing::Held;
use crate::{Admission, ClientWord, ConnId, DeviceId, Hello, Moment, Nameplate, Refused, StreamId};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec::Vec;

/// The adapter's handles the registry keeps.
pub trait Handles {
    /// What reaches a machine's link; cloned for each stream it is asked to dial.
    type Link: Clone;
    /// A spare stream a machine dialled ahead, taken by the next client.
    type Spare;
    /// Where the stream a machine dials is handed to the client waiting for it.
    type Deliver;
}

/// The registry's bounds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// Streams one device may have open, as a machine or a client.
    pub streams_per_device: u32,
    /// Machines one account may have on the link.
    pub machines_per_account: u32,
}

/// A machine as `GET /v1/machines` lists it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MachineView {
    /// Its device id.
    pub device: DeviceId,
    /// What it said of itself.
    pub hello: Hello,
    /// When its link came, in Unix seconds.
    pub since: u64,
}

/// A link that is admitted and said hello.
pub struct Arrival<L> {
    /// The account of its token.
    pub account: Sub,
    /// The device of its key.
    pub device: DeviceId,
    /// Its connection.
    pub conn: ConnId,
    /// Its hello.
    pub hello: Hello,
    /// Now, in Unix seconds.
    pub since: u64,
    /// The grant (`gid`) of the token it opened with, when the token names one.
    pub grant: Option<String>,
    /// What reaches it.
    pub link: L,
}

/// What a link leaves behind when it goes, for the adapter to close: the link itself (when it
/// was replaced), its spare, and the clients still waiting for a stream it was asked to dial.
pub struct Left<H: Handles> {
    /// The link that went.
    pub link: H::Link,
    /// Its connection.
    pub conn: ConnId,
    /// Its unused spare.
    pub spare: Option<H::Spare>,
    /// The clients that waited on it.
    pub pending: Vec<H::Deliver>,
}

/// A machine on the link.
pub(crate) struct Machine<H: Handles> {
    pub(crate) account: Sub,
    pub(crate) conn: ConnId,
    pub(crate) hello: Hello,
    pub(crate) since: u64,
    pub(crate) grant: Option<String>,
    pub(crate) link: H::Link,
    pub(crate) spare: Option<(ConnId, H::Spare)>,
    pub(crate) pending: BTreeMap<StreamId, H::Deliver>,
    /// Nameplates held by this machine alone (at most `NAMEPLATES_MOST`), for O(16) expiry and
    /// unlink cleanup without scanning every machine's invites.
    pub(crate) nameplates: BTreeMap<Nameplate, Moment>,
}

/// Every machine on the link and every device's open streams.
pub struct Registry<H: Handles> {
    pub(crate) limits: Limits,
    pub(crate) machines: BTreeMap<DeviceId, Machine<H>>,
    pub(crate) accounts: BTreeMap<Sub, BTreeSet<DeviceId>>,
    pub(crate) streams: BTreeMap<DeviceId, u32>,
    /// The invites the links hold, by nameplate (`pairing.rs`).
    pub(crate) nameplates: BTreeMap<Nameplate, Held>,
}

impl<H: Handles> Registry<H> {
    /// An empty registry with `limits`.
    #[must_use]
    pub const fn new(limits: Limits) -> Self {
        Self {
            limits,
            machines: BTreeMap::new(),
            accounts: BTreeMap::new(),
            streams: BTreeMap::new(),
            nameplates: BTreeMap::new(),
        }
    }

    /// A machine's link arrives. A link of the same device that was there is handed back.
    ///
    /// # Errors
    /// `Refused::Limited` when the account already has its most machines on the link.
    pub fn link(&mut self, arrival: Arrival<H::Link>) -> Result<Option<Left<H>>, Refused> {
        let held = self.accounts.get(&arrival.account).map_or(0, BTreeSet::len);
        let here = self
            .machines
            .get(&arrival.device)
            .is_some_and(|m| m.account == arrival.account);
        let most = usize::try_from(self.limits.machines_per_account).unwrap_or(usize::MAX);
        if !here && held >= most {
            return Err(Refused::Limited);
        }
        let old = self.remove(&arrival.device);
        self.accounts
            .entry(arrival.account.clone())
            .or_default()
            .insert(arrival.device.clone());
        let machine = Machine {
            account: arrival.account,
            conn: arrival.conn,
            hello: arrival.hello,
            since: arrival.since,
            grant: arrival.grant,
            link: arrival.link,
            spare: None,
            pending: BTreeMap::new(),
            nameplates: BTreeMap::new(),
        };
        self.machines.insert(arrival.device, machine);
        Ok(old)
    }

    /// The link `conn` of `device` went. Nothing changes when a newer link took its place.
    pub fn unlink(&mut self, device: &DeviceId, conn: ConnId) -> Option<Left<H>> {
        let current = self.machines.get(device).is_some_and(|m| m.conn == conn);
        if current { self.remove(device) } else { None }
    }

    /// The machines of `account` on the link, by device id.
    #[must_use]
    pub fn machines(&self, account: &Sub) -> Vec<MachineView> {
        let devices = self.accounts.get(account).into_iter().flatten();
        let view = |device: &DeviceId| {
            self.machines.get(device).map(|m| MachineView {
                device: device.clone(),
                hello: m.hello.clone(),
                since: m.since,
            })
        };
        devices.filter_map(view).collect()
    }

    /// How `device` admits its clients, while it holds a link of `account`.
    #[must_use]
    pub fn admission_of(&self, account: &Sub, device: &DeviceId) -> Option<Admission> {
        let machine = self.machines.get(device)?;
        (machine.account == *account).then(|| machine.hello.admission())
    }

    /// The word `device`, on a link of `account`, is told of a stream's client (`member` or a
    /// guest): none while it holds no such link, since then it cannot be decided.
    #[must_use]
    pub fn client_word(
        &self,
        account: &Sub,
        device: &DeviceId,
        member: bool,
    ) -> Option<ClientWord> {
        let machine = self
            .machines
            .get(device)
            .filter(|m| m.account == *account)?;
        Some(match (machine.hello.says_admission(), member) {
            (false, _) => ClientWord::Unsaid,
            (true, true) => ClientWord::Member,
            (true, false) => ClientWord::Guest,
        })
    }

    /// The machine of `account` whose link opened with a token of `grant`, while it holds it.
    #[must_use]
    pub fn device_of_grant(&self, account: &Sub, grant: &str) -> Option<DeviceId> {
        let devices = self.accounts.get(account)?;
        devices
            .iter()
            .find(|d| {
                let machine = self.machines.get(*d);
                machine.is_some_and(|m| m.grant.as_deref() == Some(grant))
            })
            .cloned()
    }

    /// A spare stream `conn` of `device` waits for a client. The spare it replaces is handed back
    /// to be closed; a device with no link gets its own spare back, to be closed `4404`.
    ///
    /// # Errors
    /// The spare itself, when the device holds no link.
    pub fn offer_spare(
        &mut self,
        device: &DeviceId,
        conn: ConnId,
        spare: H::Spare,
    ) -> Result<Option<H::Spare>, H::Spare> {
        match self.machines.get_mut(device) {
            Some(machine) => Ok(machine.spare.replace((conn, spare)).map(|(_, old)| old)),
            None => Err(spare),
        }
    }

    /// The spare `conn` of `device` ended unused; a newer spare stays.
    pub fn drop_spare(&mut self, device: &DeviceId, conn: ConnId) -> Option<H::Spare> {
        let machine = self.machines.get_mut(device)?;
        if machine.spare.as_ref().is_some_and(|(c, _)| *c == conn) {
            return machine.spare.take().map(|(_, spare)| spare);
        }
        None
    }

    /// What reaches every link, to say the relay restarts.
    pub fn links(&self) -> impl Iterator<Item = (&DeviceId, &H::Link)> {
        self.machines.iter().map(|(device, m)| (device, &m.link))
    }

    /// What reaches each link of `account`, by device.
    pub fn account_links(&self, account: &Sub) -> impl Iterator<Item = (&DeviceId, &H::Link)> {
        let devices = self.accounts.get(account).into_iter().flatten();
        devices.filter_map(|d| self.machines.get_key_value(d).map(|(d, m)| (d, &m.link)))
    }

    /// What reaches `device`'s link, when it holds one.
    #[must_use]
    pub fn link_of(&self, device: &DeviceId) -> Option<&H::Link> {
        self.machines.get(device).map(|m| &m.link)
    }

    /// How many machines are on the link.
    #[must_use]
    pub fn machine_count(&self) -> usize {
        self.machines.len()
    }

    /// Takes `device`'s machine out of the registry.
    fn remove(&mut self, device: &DeviceId) -> Option<Left<H>> {
        let machine = self.machines.remove(device)?;
        // A link's invites go with it: O(NAMEPLATES_MOST) removal instead of scanning all links.
        for nameplate in machine.nameplates.keys() {
            if self
                .nameplates
                .get(nameplate)
                .is_some_and(|held| held.device == *device)
            {
                self.nameplates.remove(nameplate);
            }
        }
        if let Some(devices) = self.accounts.get_mut(&machine.account) {
            devices.remove(device);
            if devices.is_empty() {
                self.accounts.remove(&machine.account);
            }
        }
        Some(Left {
            link: machine.link,
            conn: machine.conn,
            spare: machine.spare.map(|(_, spare)| spare),
            pending: machine.pending.into_values().collect(),
        })
    }
}

#[cfg(test)]
#[path = "registry_tests.rs"]
mod tests;
