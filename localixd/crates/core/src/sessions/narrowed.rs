//! A connection's grant changed (S1, `Core::regranted`): every session it watches that the new
//! grant no longer covers, decided as `session/list` decides (`sessions.read` in the session's
//! folder and harness), is left as if the client had left it. No update or question of it reaches
//! the connection any more, and the questions put to it are taken back. The connection stays, and
//! the session's turn goes on for its other watchers (D6).

use localixd_contracts::ids::SessionId;

use super::Sessions;
use crate::index::may_list;
use crate::{ConnId, World};

impl Sessions {
    /// `conn`'s grant was replaced: it leaves each live session its grant no longer covers.
    pub(crate) fn regranted(&mut self, world: &mut World, conn: ConnId) {
        let Some(grant) = world.peers().get(conn).map(|peer| peer.grant().clone()) else {
            return;
        };
        let watched: Vec<SessionId> = self
            .watching
            .get(&conn)
            .map_or_default(|sessions| sessions.keys().cloned().collect());
        for id in watched {
            let uncovered = self
                .live
                .get(&id)
                .is_some_and(|live| !may_list(&grant, Some(&live.cwd), &live.harness));
            if uncovered {
                self.leave(world, &id, conn);
            }
        }
    }
}
