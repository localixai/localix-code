//! Presence, pairing and budgets behind their locks (docs/RELAY.md, "The link", "Streams",
//! "Limits"). Every socket's task calls in here; a lock is held for one rule's step and never
//! across an await, and what the step hands back (a replaced link, a spare, a waiting client) is
//! acted on after the lock is let go. A device's byte budget lives while it holds a stream.

use crate::ports::{Entropy, Ticks};
use relay_domain::Sub;
use relay_domain::{
    Admission, Arrival, Bucket, ClientWord, ConnId, DeviceId, Handles, Left, Limits, MachineView,
    Nameplate, Pace, Rate, Refused, Registry, Route, Span, StreamId, restart_delay,
};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// The relay's machines, streams and budgets.
pub struct Presence<H: Handles> {
    registry: Mutex<Registry<H>>,
    budgets: Mutex<BTreeMap<DeviceId, Arc<Mutex<Bucket>>>>,
    rate: Rate,
    ticks: Arc<dyn Ticks>,
    entropy: Arc<dyn Entropy>,
    conns: AtomicU64,
}

impl<H: Handles> Presence<H> {
    /// Empty, with these bounds.
    #[must_use]
    pub fn new(
        limits: Limits,
        rate: Rate,
        ticks: Arc<dyn Ticks>,
        entropy: Arc<dyn Entropy>,
    ) -> Self {
        Self {
            registry: Mutex::new(Registry::new(limits)),
            budgets: Mutex::default(),
            rate,
            ticks,
            entropy,
            conns: AtomicU64::new(0),
        }
    }

    /// A number for a new connection, unique in this process.
    pub fn conn(&self) -> ConnId {
        ConnId::new(self.conns.fetch_add(1, Ordering::Relaxed))
    }

    /// A fresh stream id: 16 random bytes in hexadecimal.
    pub fn stream_id(&self) -> StreamId {
        let bytes = self.entropy.bytes();
        let mut half = [0u8; 16];
        half.copy_from_slice(bytes.get(..16).unwrap_or(&[0; 16]));
        StreamId::from_random(&half)
    }

    /// How long a machine waits before it reconnects after a restart: spread over `spread`.
    pub fn restart_delay(&self, spread: Span) -> Span {
        let bytes = self.entropy.bytes();
        let mut first = [0u8; 8];
        first.copy_from_slice(bytes.get(..8).unwrap_or(&[0; 8]));
        restart_delay(u64::from_be_bytes(first), spread)
    }

    /// A machine's link arrives; the link it replaces, if any.
    ///
    /// # Errors
    /// `Refused::Limited` at the account's most machines.
    pub fn link(&self, arrival: Arrival<H::Link>) -> Result<Option<Left<H>>, Refused> {
        self.registry().link(arrival)
    }

    /// A link ended; what it leaves, unless a newer link took its place.
    pub fn unlink(&self, device: &DeviceId, conn: ConnId) -> Option<Left<H>> {
        self.registry().unlink(device, conn)
    }

    /// The machines of `account` on the link.
    pub fn machines(&self, account: &Sub) -> Vec<MachineView> {
        self.registry().machines(account)
    }

    /// A spare waits; the spare it replaces, or itself back when the device holds no link.
    ///
    /// # Errors
    /// The spare, when its device holds no link.
    pub fn offer_spare(
        &self,
        device: &DeviceId,
        conn: ConnId,
        spare: H::Spare,
    ) -> Result<Option<H::Spare>, H::Spare> {
        self.registry().offer_spare(device, conn, spare)
    }

    /// A spare ended unused.
    pub fn drop_spare(&self, device: &DeviceId, conn: ConnId) -> Option<H::Spare> {
        self.registry().drop_spare(device, conn)
    }

    /// A client of `account` asks for a stream to `machine`: its route, and the word the machine
    /// is told of the client, decided under the same lock, while the machine holds its link.
    ///
    /// # Errors
    /// `Offline` or `Limited`.
    pub fn connect(
        &self,
        account: &Sub,
        pair: (&DeviceId, &DeviceId),
        id: StreamId,
        deliver: H::Deliver,
    ) -> Result<(Route<H>, ClientWord), Refused> {
        let mut registry = self.registry();
        let route = registry.connect(account, pair, id, deliver)?;
        let word = registry.client_word(account, pair.0, true);
        Ok((route, word.ok_or(Refused::Offline)?))
    }

    /// `device`'s link holds an invite under `nameplate` for `span` from now; whether it is held.
    pub fn hold(&self, device: &DeviceId, nameplate: Nameplate, span: Span) -> bool {
        let now = self.ticks.now();
        self.registry()
            .hold(device, nameplate, (now.after(span), now))
    }

    /// `device` withdrew its invite under `nameplate`.
    pub fn withdraw(&self, device: &DeviceId, nameplate: &Nameplate) {
        self.registry().withdraw(device, nameplate);
    }

    /// The machine whose link holds `nameplate` now, and its account; the nameplate is taken.
    pub fn take_nameplate(&self, nameplate: &Nameplate) -> Option<(DeviceId, Sub)> {
        let now = self.ticks.now();
        let mut registry = self.registry();
        let machine = registry.take_nameplate(nameplate, now)?;
        let account = registry.account_of(&machine)?.clone();
        Some((machine, account))
    }

    /// How `machine` admits its clients, while it holds a link of `account`.
    pub fn admission_of(&self, account: &Sub, machine: &DeviceId) -> Option<Admission> {
        self.registry().admission_of(account, machine)
    }

    /// The machine of `account` on a link opened with a token of `grant`.
    pub fn device_of_grant(&self, account: &Sub, grant: &str) -> Option<DeviceId> {
        self.registry().device_of_grant(account, grant)
    }

    /// The account of `machine`, while it holds a link.
    pub fn account_of(&self, machine: &DeviceId) -> Option<Sub> {
        self.registry().account_of(machine).cloned()
    }

    /// A guest asks for a stream to `machine`, counted under `guest`: its route, and the word
    /// the machine is told, decided under the same lock.
    ///
    /// # Errors
    /// `Offline` or `Limited`.
    pub fn connect_guest(
        &self,
        (machine, guest): (&DeviceId, &DeviceId),
        id: StreamId,
        deliver: H::Deliver,
    ) -> Result<(Route<H>, ClientWord), Refused> {
        let mut registry = self.registry();
        let route = registry.connect_guest(machine, guest, id, deliver)?;
        let account = registry
            .account_of(machine)
            .cloned()
            .ok_or(Refused::Offline)?;
        let word = registry.client_word(&account, machine, false);
        Ok((route, word.ok_or(Refused::Offline)?))
    }

    /// A machine dialled `id`: where its stream goes.
    pub fn claim(&self, machine: &DeviceId, id: &StreamId) -> Option<H::Deliver> {
        self.registry().claim(machine, id)
    }

    /// A client stopped waiting for `id`.
    pub fn abandon(&self, machine: &DeviceId, id: &StreamId) -> bool {
        self.registry().abandon(machine, id)
    }

    /// A pairing ended; the budgets of the devices it left with no stream go.
    pub fn release(&self, machine: &DeviceId, client: &DeviceId) {
        let idle = self.registry().release(machine, client);
        let mut budgets = self.budgets();
        for device in idle {
            budgets.remove(&device);
        }
    }

    /// The per-device byte bucket for `device`, acquired once per stream to avoid taking the
    /// global budgets lock or allocating on every frame.
    pub fn bucket(&self, device: &DeviceId) -> Arc<Mutex<Bucket>> {
        let now = self.ticks.now();
        let mut budgets = self.budgets();
        if let Some(bucket) = budgets.get(device) {
            return Arc::clone(bucket);
        }
        let bucket = Arc::new(Mutex::new(Bucket::new(self.rate, now)));
        budgets.insert(device.clone(), Arc::clone(&bucket));
        bucket
    }

    /// Accounts `bytes` against an already-acquired per-device `bucket`.
    pub fn pace_bucket(&self, bucket: &Mutex<Bucket>, bytes: usize) -> Pace {
        let now = self.ticks.now();
        let bytes = u64::try_from(bytes).unwrap_or(u64::MAX);
        bucket
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take(bytes, now)
    }

    /// `device` sent `bytes` on a stream.
    pub fn pace(&self, device: &DeviceId, bytes: usize) -> Pace {
        let bucket = self.bucket(device);
        self.pace_bucket(&bucket, bytes)
    }

    /// What reaches `device`'s link, when it holds one.
    pub fn link_of(&self, device: &DeviceId) -> Option<H::Link> {
        self.registry().link_of(device).cloned()
    }

    /// What reaches each link of `account`, by device.
    pub fn links_of(&self, account: &Sub) -> Vec<(DeviceId, H::Link)> {
        self.registry()
            .account_links(account)
            .map(|(device, link)| (device.clone(), link.clone()))
            .collect()
    }

    /// What reaches every link.
    pub fn links(&self) -> Vec<H::Link> {
        self.registry()
            .links()
            .map(|(_, link)| link.clone())
            .collect()
    }

    /// How many machines are on the link.
    pub fn machine_count(&self) -> usize {
        self.registry().machine_count()
    }

    fn registry(&self) -> MutexGuard<'_, Registry<H>> {
        self.registry.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn budgets(&self) -> MutexGuard<'_, BTreeMap<DeviceId, Arc<Mutex<Bucket>>>> {
        self.budgets.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
#[path = "presence_tests.rs"]
mod tests;
