//! A new set of grants, read from `access.toml` after it changed: every open connection takes its
//! device's, read anew (S1), and one whose device is not let in any more is closed.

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
        let open: Vec<(ConnId, DeviceId)> = self
            .world
            .peers
            .iter()
            .map(|(conn, peer)| (conn, peer.grant().device.clone()))
            .collect();
        for (conn, device) in open {
            if let Some(grant) = grants.iter().find(|grant| grant.device == device) {
                self.world.regrant(conn, grant.clone());
                continue;
            }
            let revoked = Log::new(Level::Info, "access.revoked").with("device", device.as_str());
            self.world.log(revoked);
            self.world.out.push(Effect::CloseClient(conn));
            self.client(conn, ClientEvent::Closed);
        }
    }
}
