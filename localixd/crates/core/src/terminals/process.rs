//! `_ai.localix/terminals/ofProcess`: which terminal a process runs in, for a program that wants
//! to act on the terminal it was started from (an agent's tool, a hook). The terminal whose
//! program is the process or one above it, at most [`LINEAGE`] levels up; the chain is read by
//! the system's side (`ReadCall::Lineage`, R6), never here. Only a terminal the asking device may
//! reach is named (S1): one it may not is as if there were none.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::{TerminalsOfProcessParams, TerminalsOfProcessResult};

use super::terminal::Life;
use super::{Terminals, Waiting};
use crate::World;
use crate::io::{ReadAnswer, ReadCall};
use crate::machine::{self, Caller, Reply};

/// The most levels above a process looked at for a terminal's program.
pub const LINEAGE: usize = 64;

impl Terminals {
    /// `ofProcess`: the process's chain asked of the system.
    pub(super) fn of_process(world: &mut World, from: Caller, params: &TerminalsOfProcessParams) {
        let Ok(pid) = u32::try_from(params.pid.get()) else {
            return answer(world, from, None);
        };
        let waiting = machine::Waiting::Terminals(Waiting::Lineage { from });
        world.read(ReadCall::Lineage(pid), waiting);
    }

    /// The chain read: the nearest process in it that is the program of a terminal the device
    /// may reach, open and not being closed.
    pub(super) fn of_lineage(&self, world: &mut World, from: Caller, reply: Reply) {
        let chain = match reply {
            Reply::Read(ReadAnswer::Lineage(chain)) => chain,
            Reply::Rpc(Err(error)) => return world.answer(from.conn, from.req, Err(error)),
            Reply::Rpc(Ok(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                let error = Error::internal_error().data("an answer of another kind");
                return world.answer(from.conn, from.req, Err(error));
            }
        };
        let found = (chain.iter().take(LINEAGE.saturating_add(1))).find_map(|pid| {
            self.open.iter().find(|terminal| {
                terminal.pid == Some(*pid)
                    && terminal.life == Life::Running
                    && terminal.reachable(world, from.conn)
            })
        });
        let id = found.map(|terminal| terminal.id.clone());
        answer(world, from, id);
    }
}

fn answer(
    world: &mut World,
    from: Caller,
    terminal_id: Option<localixd_contracts::ids::TerminalId>,
) {
    let result = TerminalsOfProcessResult {
        terminal_id,
        meta: None,
    };
    world.answer_with(from.conn, from.req, &result);
}
