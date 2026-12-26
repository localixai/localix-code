//! `session/cancel` from a client (D6): the one way a turn is stopped, and a subagent's own work
//! beside its parent's. It is a notification, so the gate every request passes never sees it; what
//! the method's row asks (`sessions.cancel`, S1) is decided here, in the place of the session it
//! names, or of the session that started the subagent it names. One of a session this connection may
//! not know of (`system.rs`) is nobody's and dropped. One not allowed is dropped and
//! logged, as a notification has no answer, and a grant that says ask is a no: there is no call to
//! hold while a manager is asked.

use localixd_contracts::access::Capability;
use localixd_contracts::acp::CancelSessionNotification;
use localixd_contracts::ids::SessionId;
use serde_json::json;

use super::{Event, Sessions, ours};
use crate::access::{Access, allows, hidden};
use crate::{ConnId, World, machine};

/// The notification's method.
const CANCEL: &str = "session/cancel";

impl Sessions {
    /// `conn` said `session/cancel`: the turn of the session it names is stopped, or the work of
    /// a subagent whose parent it watches (the session that started it goes on).
    pub(super) fn cancel_said(
        &mut self,
        world: &mut World,
        conn: ConnId,
        cancel: &CancelSessionNotification,
    ) {
        let id = ours(&cancel.session_id);
        let child = cancel.session_id.0.as_ref();
        if let Some(live) = self.live.get(&id) {
            if live.owner.is_none_or(|owner| owner.conn == conn)
                && !hidden(world, conn, &id)
                && self.may_cancel(world, conn, &id)
            {
                stopped(self, world, &id);
            }
        } else if let Some((harness, parent)) = self.live.subagent_watched_by(child, conn)
            && self.may_cancel(world, conn, &parent)
        {
            world.notify_harness(&harness, CANCEL, json!({ "sessionId": child }));
        }
    }

    /// Whether `conn`'s device may stop work in the live session `id`; a refusal is logged.
    fn may_cancel(&self, world: &mut World, conn: ConnId, id: &SessionId) -> bool {
        let Some((live, peer)) = self.live.get(id).zip(world.peers().get(conn)) else {
            return false;
        };
        let capability = Capability::SessionsCancel;
        let (folder, harness) = (Some(live.cwd.as_str()), Some(&live.harness));
        if allows(peer.grant(), capability, folder, harness) {
            return true;
        }
        let device = peer.grant().device.clone();
        // Logged; the refusal itself has nobody to go to.
        let _unsent = Access::not_granted(world, &device, CANCEL, capability);
        false
    }
}

/// A client stopped the session's work: its queue hears it first, so nothing of it goes on after.
pub(super) fn stopped(sessions: &mut Sessions, world: &mut World, id: &SessionId) {
    let running = sessions
        .live
        .get(id)
        .is_some_and(super::live::Live::turning);
    let session = id.clone();
    world.emit(machine::Event::Sessions(Event::Stopped {
        session,
        running,
    }));
    super::queued::stop(sessions, world, id);
}
