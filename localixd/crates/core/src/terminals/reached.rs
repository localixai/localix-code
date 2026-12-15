//! What another family may learn of a terminal: the folder it was opened in, and only when the
//! asking connection's device may reach it (S1). The work family names a terminal in a task's
//! links only through this, so a task never links a terminal its device may not reach or one
//! opened outside the task's project.

use localixd_contracts::ids::TerminalId;

use super::Terminals;
use crate::{ConnId, World};

impl Terminals {
    /// The folder terminal `id` was opened in, when it is open and `conn`'s device may reach it.
    pub(crate) fn reached(&self, world: &World, conn: ConnId, id: &TerminalId) -> Option<String> {
        (self.open.iter())
            .find(|terminal| &terminal.id == id)
            .filter(|terminal| terminal.reachable(world, conn))
            .map(|terminal| terminal.cwd.clone())
    }
}
