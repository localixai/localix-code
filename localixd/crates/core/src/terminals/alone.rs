//! A harness's sign-in in a terminal is the connection's that opened it alone (`terminal.rs`,
//! `reachable`): when that connection goes, nobody may reach the terminal any more, so its
//! program is ended as `_ai.localix/terminals/close` ends it, and one already ended is forgotten.
//! A sign-in left running would hold a code or a loopback port open for no one.

use localixd_contracts::ext::terminals::TerminalSource;

use super::Terminals;
use super::terminal::Life;
use crate::io::TerminalCall;
use crate::{ConnId, World};

impl Terminals {
    /// The sign-ins `conn` opened end with it.
    pub(super) fn forsaken(&mut self, world: &mut World, conn: ConnId) {
        let alone = |source: &TerminalSource| matches!(source, TerminalSource::SignIn { .. });
        self.open.retain_mut(|terminal| {
            if terminal.opened_by != conn || !alone(&terminal.source) {
                return true;
            }
            match terminal.life {
                Life::Running => {
                    world.terminal(TerminalCall::Close(terminal.id.clone()));
                    terminal.life = Life::Closing;
                    true
                }
                Life::Closing => true,
                Life::Ended(_) => false,
            }
        });
    }
}
