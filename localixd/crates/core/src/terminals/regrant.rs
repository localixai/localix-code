//! The grants changed: the person's shell, or a harness's sign-in, whose opener's device is now
//! refused it outright (a device lowered to `viewer`, one whose shell or sign-ins were set to
//! `deny`, one no longer let in) is closed, its program ended as `_ai.localix/terminals/close`
//! ends it (B7). A device whose grant
//! still asks keeps the shell it was let open; a viewer that may no longer reach any terminal is
//! sent nothing of it, as every frame goes only to those that may reach it now. An agent's own
//! program is not ended: it goes on for the devices that may still reach it, as a session does,
//! and its opener, refused it now, reaches it no more (`Terminal::reachable`). What a device
//! still waits for in a terminal it may not reach now is refused (`Terminal::refuse_waits`), and
//! an open still waiting for its folder is decided again once it is read ([`denied`]).

use localixd_contracts::access::{Capability, Decision, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;

use super::Terminals;
use super::terminal::Life;
use crate::World;
use crate::access::{Need, decision_for, refusal};

/// The refusal of a terminal that needs `need` to a device of `grant`: that it has no role here,
/// or that its role does not hold it.
pub(super) fn refused(grant: &DeviceGrant, need: &Need) -> Error {
    let reason = if grant.has_no_role() {
        RefusalReason::NoRole
    } else {
        RefusalReason::NotGranted
    };
    refusal(reason, Some(need.capability))
}

/// The refusal of an open whose folder was read, when its device's grant denies it by now: the
/// gate passed it before the read, and a grant may change meanwhile. One that asks passes, as
/// the gate let the call through by a manager's yes.
pub(super) fn denied(grant: &DeviceGrant, need: &Need) -> Option<Error> {
    (decision_for(grant, need, false) == Decision::Deny).then(|| refused(grant, need))
}

impl Terminals {
    /// Closes each running shell or sign-in whose opener's device `grants` refuse it now, and
    /// refuses each wait whose connection may not reach its terminal. Every connection has its
    /// new grant by then.
    pub(crate) fn regranted(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        let held = [Capability::TerminalsShell, Capability::AgentsLogin];
        for terminal in &mut self.open {
            terminal.refuse_waits(world);
            if terminal.life != Life::Running || !held.contains(&terminal.need.capability) {
                continue;
            }
            let kept = (grants.iter())
                .find(|grant| grant.device == terminal.opener)
                .is_some_and(|grant| decision_for(grant, &terminal.need, false) != Decision::Deny);
            if !kept {
                terminal.close(world);
            }
        }
    }
}
