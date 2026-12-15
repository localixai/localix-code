//! A new set of grants, read from `access.toml` after it changed: every open connection takes its
//! device's, read anew (S1), and leaves each session the new grant no longer covers; one whose
//! device is not let in any more is closed.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::DeviceId;

use super::Core;
use crate::input::ClientEvent;
use crate::{ConnId, Effect, Level, Log};

impl Core {
    /// Each open connection takes its device's new grant; a device not let in any more is closed
    /// (`Effect::CloseClient`) and left at once, as when it leaves.
    pub(super) fn regranted(&mut self, grants: &[DeviceGrant]) {
        self.world
            .log(Log::new(Level::Info, "access.grants").with("devices", grants.len()));
        self.work.regranted(&mut self.world, grants);
        let open: Vec<(ConnId, DeviceId)> = self
            .world
            .peers
            .iter()
            .map(|(conn, peer)| (conn, peer.grant().device.clone()))
            .collect();
        for (conn, device) in open {
            if let Some(grant) = grants.iter().find(|grant| grant.device == device) {
                self.world.regrant(conn, grant.clone());
                // Narrowed out of a session it watched: it is sent nothing more of it (S1).
                self.sessions.regranted(&mut self.world, conn);
                continue;
            }
            let revoked = Log::new(Level::Info, "access.revoked").with("device", device.as_str());
            self.world.log(revoked);
            self.world.out.push(Effect::CloseClient(conn));
            self.client(conn, ClientEvent::Closed);
        }
        // A permit whose device may no longer hold it ends (LXD-043).
        let held =
            (self.computer.permit_session().cloned()).and_then(|id| self.sessions.place(&id));
        self.computer.regranted(&mut self.world, held.as_ref());
    }
}
