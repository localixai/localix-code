//! A connection's grant changed (S1, `Core::regranted`): every session it watches that the new
//! grant no longer covers, decided as `session/list` decides (`sessions.read` in the session's
//! folder and harness), is left as if the client had left it. No update or question of it reaches
//! the connection any more, and the questions put to it are taken back. In a session it goes on
//! watching, a question its device may no longer answer is taken back too. It is asked nothing
//! more for the MCP servers it declared in a chat it may serve no more ([`may_serve`]). The
//! connection stays, and the session's turn goes on for its other watchers (D6).
//!
//! What a connection asked and still waits, for the session to open or to be made, was decided on
//! the grant it had: it is decided again as it is taken up ([`Sessions::overruled`]), by all the
//! gate asked for it and on its device's grant by then, whether the connection is still here or
//! not.

use std::path::Path;

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant};
use localixd_contracts::acp::{Error, McpServer, SetSessionConfigOptionRequest};
use localixd_contracts::ids::{HarnessId, SessionId};
use serde_json::Value;

use super::live::{Live, Work};
use super::{Sessions, Wait, Waiting};
use crate::access::touches::Touched;
use crate::access::{Access, Need, decision_for};
use crate::index::may_list;
use crate::{ConnId, World, machine};

impl Sessions {
    /// `conn`'s grant was replaced: it leaves each live session its grant no longer covers,
    /// and gives back each question its device may no longer answer.
    pub(crate) fn regranted(&mut self, world: &mut World, conn: ConnId) {
        let Some(grant) = world.peers().get(conn).map(|peer| peer.grant().clone()) else {
            return;
        };
        let watched: Vec<SessionId> = self
            .watching
            .get(&conn)
            .map_or_default(|sessions| sessions.iter().cloned().collect());
        for id in watched {
            let uncovered = self
                .live
                .get(&id)
                .is_some_and(|live| !may_list(&grant, Some(&live.cwd), &live.harness));
            if uncovered {
                self.leave(world, &id, conn);
            }
        }
        self.retract_asks(world, conn);
        self.tied_regranted(world, conn);
        self.mcp_regranted(world, conn);
    }

    /// The grants changed: each piece of work waiting for a session to open, its record still
    /// being read or not, keeps its device's new one.
    pub(crate) fn regranted_waiting(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        for work in self.live.waiting() {
            work.regrant(grants);
        }
        for asked in world.asks.values_mut() {
            if let machine::Waiting::Sessions(Waiting(Wait::Found { work, .. })) =
                &mut asked.waiting
            {
                work.regrant(grants);
            }
        }
    }

    /// Whether the device `work` waited for may do it no more: it is answered so, as the gate
    /// would have, and nothing of it is done.
    pub(super) fn overruled(&mut self, world: &mut World, id: &SessionId, work: &Work) -> bool {
        let Some(error) = (self.live.get(id)).and_then(|live| refused(world, live, work)) else {
            return false;
        };
        self.fail_work(world, id, work, error);
        true
    }
}

/// What `conn`'s device may do now; none when the connection is gone.
pub(super) fn grant_of(world: &World, conn: ConnId) -> Option<DeviceGrant> {
    world.peers().get(conn).map(|peer| peer.grant().clone())
}

/// Why `work` is refused in the session `live` on its device's grant as it is now; none when it
/// is not, or is the daemon's own. Its connection may have left: what it asked goes on without it
/// (D6) as long as its device may still ask it.
fn refused(world: &mut World, live: &Live, work: &Work) -> Option<Error> {
    let place = place(world, &live.cwd, &live.harness);
    // Read back from what was written of the request's own types: never otherwise.
    let unread = || Some(Error::invalid_params());
    match work {
        Work::Open(opened) => {
            let Ok(servers) = serde_json::from_value::<Vec<McpServer>>(opened.mcp.clone()) else {
                return unread();
            };
            let touched = Touched::open("", Some(Path::new(&opened.cwd)), &servers);
            let asked = ("session/resume", &touched);
            Access::refused_now(world, opened.grant.as_ref(), asked, &place)
        }
        Work::Prompt { grant, .. } => {
            let asked = ("session/prompt", &Touched::session(""));
            Access::refused_now(world, grant.as_ref(), asked, &place)
        }
        Work::Configure { raw, grant, .. } => {
            let Ok(set) = serde_json::from_value::<SetSessionConfigOptionRequest>(raw.clone())
            else {
                return unread();
            };
            let touched = Touched::option("", &set.config_id.0, &set.value);
            let asked = ("session/set_config_option", &touched);
            Access::refused_now(world, grant.as_ref(), asked, &place)
        }
        Work::Behind { .. } => None,
    }
}

/// Why `conn`'s device may not have the session it asked for, just made in `cwd` of `harness` with
/// the MCP servers `mcp`; none when it may. A client that left has no use for it.
pub(super) fn start_refused(
    world: &mut World,
    conn: ConnId,
    (cwd, harness): (&str, &HarnessId),
    mcp: Value,
) -> Option<Error> {
    let Ok(servers) = serde_json::from_value::<Vec<McpServer>>(mcp) else {
        return Some(Error::invalid_params());
    };
    let (grant, place) = (grant_of(world, conn), place(world, cwd, harness));
    let asked = ("session/new", &Touched::made(cwd, &servers));
    Access::refused_now(world, grant.as_ref(), asked, &place)
}

/// Whether `conn` is here and its device may still serve MCP servers of a session at `at`: it may
/// read that session, and start one there, as declaring them needs.
pub(super) fn may_serve(world: &World, conn: ConnId, at: &AskTarget) -> bool {
    world.peers().get(conn).is_some_and(|peer| {
        let needs = [Capability::SessionsRead, Capability::SessionsStart].map(|capability| Need {
            capability,
            target: at.clone(),
        });
        needs
            .iter()
            .all(|need| decision_for(peer.grant(), need, false) != Decision::Deny)
    })
}

/// Where a session is, as the gate names it.
pub(super) fn place(world: &World, cwd: &str, harness: &HarnessId) -> AskTarget {
    AskTarget {
        folder: Some(world.paths.normal(cwd).unwrap_or_else(|| cwd.to_owned())),
        harness: Some(harness.clone()),
    }
}
