//! The grants changed: the person's shell, or a harness's sign-in, whose opener's device is now
//! refused it outright (a device lowered to `viewer`, one whose shell or sign-ins were set to
//! `deny`, one no longer let in) is closed, its program ended as `_ai.localix/terminals/close`
//! ends it (B7). A device whose grant
//! still asks keeps the shell it was let open; a viewer that may no longer reach any terminal is
//! sent nothing of it, as every frame goes only to those that may reach it now.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};

use super::Terminals;
use super::terminal::Life;
use crate::World;
use crate::access::decision_for;
use crate::io::TerminalCall;

impl Terminals {
    /// Closes each running shell or sign-in whose opener's device `grants` refuse it now.
    pub(crate) fn regranted(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        let held = [Capability::TerminalsShell, Capability::AgentsLogin];
        for terminal in &mut self.open {
            if terminal.life != Life::Running || !held.contains(&terminal.need.capability) {
                continue;
            }
            let kept = (grants.iter())
                .find(|grant| grant.device == terminal.opener)
                .is_some_and(|grant| decision_for(grant, &terminal.need, false) != Decision::Deny);
            if !kept {
                world.terminal(TerminalCall::Close(terminal.id.clone()));
                terminal.life = Life::Closing;
            }
        }
    }
}
