//! What a revocation tells the connections it closes: each one with a word is told first, so it
//! closes `4403`; a listener's (the socket, the TCP port) are counted by device and said in
//! `access.log` once per device when the core has settled, `<n> connection(s) closed` (a link
//! stream says its own). And what a change of the grants tells a connection that stays: one whose
//! transport keeps something open by its device's grant looks at that grant again.

use std::collections::BTreeMap;
use std::sync::Arc;

use localixd_contracts::ids::DeviceId;
use localixd_core::ConnId;
use tokio::sync::{Notify, oneshot};

use crate::access_log::AccessEvent;
use crate::log::Logger;

/// The connections a revocation may close, and those it closed since the last settle.
#[derive(Debug, Default)]
pub(super) struct Revocations {
    /// What tells a connection its close is a revocation (`Accepted::revoke`).
    words: BTreeMap<ConnId, oneshot::Sender<()>>,
    /// What tells a connection that grants changed (`Accepted::regranted`).
    grants: BTreeMap<ConnId, Arc<Notify>>,
    /// The device of each listener's connection (`Accepted::listener`).
    listened: BTreeMap<ConnId, DeviceId>,
    /// The listener's connections closed since the core last settled, by device.
    closed: BTreeMap<DeviceId, usize>,
}

impl Revocations {
    /// A connection opened: what tells it of a revocation and of changed grants, and its device
    /// when a listener took it.
    pub(super) fn opened(
        &mut self,
        conn: ConnId,
        (word, grants): (Option<oneshot::Sender<()>>, Option<Arc<Notify>>),
        listener: Option<DeviceId>,
    ) {
        if let Some(word) = word {
            self.words.insert(conn, word);
        }
        if let Some(grants) = grants {
            self.grants.insert(conn, grants);
        }
        if let Some(device) = listener {
            self.listened.insert(conn, device);
        }
    }

    /// The devices' grants changed: each connection that asked is told, once however many changes
    /// it has not looked at yet.
    pub(super) fn regranted(&self) {
        for grants in self.grants.values() {
            grants.notify_one();
        }
    }

    /// The core closes `conn` for its device's revocation: told, and counted.
    pub(super) fn revoke(&mut self, conn: ConnId) {
        self.grants.remove(&conn);
        if let Some(word) = self.words.remove(&conn) {
            let _gone = word.send(());
        }
        if let Some(device) = self.listened.remove(&conn) {
            *self.closed.entry(device).or_default() += 1;
        }
    }

    /// `conn` closed on its own: nothing to tell it.
    pub(super) fn gone(&mut self, conn: ConnId) {
        self.grants.remove(&conn);
        self.words.remove(&conn);
        self.listened.remove(&conn);
    }

    /// What was closed since the last settle, said once per device.
    pub(super) fn settle(&mut self, log: Logger) {
        for (device, closed) in std::mem::take(&mut self.closed) {
            log.access(&AccessEvent::Revoked {
                device: device.to_string(),
                reason: format!("{closed} connection(s) closed"),
            });
        }
    }
}
