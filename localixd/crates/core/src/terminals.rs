//! Terminals the daemon keeps open (`_ai.localix/terminals/*`): a program in a pseudo-terminal of
//! its own, which clients open, attach to from any device, type into, resize and close. The core
//! keeps each one's state (`terminal.rs`) and its last output (`ring.rs`), and asks the shell to
//! drive its PTY ([`Effect::Terminal`](crate::Effect::Terminal)), hearing back its output and end
//! ([`Input::Terminal`](crate::Input::Terminal)). What a source runs is data (`source.rs`, D1).
//!
//! Access (S1): `open` passes the gate by its source's need; a call on an open terminal is
//! decided here, against the terminal's own need, for every device but the one that opened it.
//! A connection going away only detaches (D6). Everything is bounded (S6): [`TERMINALS`] open at
//! once, [`KEPT`] bytes kept of each, [`INPUT`] bytes typed in one call.

mod call;
mod calls;
mod ring;
mod source;
mod terminal;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::panic_in_result_fn,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::TerminalsOpenParams;
use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

pub use call::Call;
pub use ring::{Ring, Since};
pub use source::{TERM, need_of};

use self::source::Run;
use self::terminal::{Life, Terminal};
use crate::access::refusal;
use crate::harnesses::Launch;
use crate::input::Ended;
use crate::io::{ReadAnswer, TerminalEvent};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, Level, Log, World};

/// The most terminals open at once, those still opening counted.
pub const TERMINALS: usize = 16;
/// The bytes kept of each terminal's output, for a client attaching later.
pub const KEPT: usize = 256 * 1024;
/// The most bytes typed in one `input`.
pub const INPUT: usize = 64 * 1024;
/// The capability opening a harness's own command needs: the `open` row's (`contracts::protocol`).
const HARNESS_NEEDS: Capability = Capability::SessionsStart;

/// What the terminals family waits for.
#[derive(Debug, Clone, PartialEq)]
pub enum Waiting {
    /// The folder's real path, before the terminal opens there.
    Folder {
        /// Who asked.
        from: Caller,
        /// What it opens.
        opening: Box<Opening>,
    },
}

/// A terminal asked for while its folder is read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opening {
    params: TerminalsOpenParams,
    run: Run,
}

/// The terminals family's machine.
#[derive(Debug, Default)]
pub struct Terminals {
    /// The open terminals, oldest first; at most [`TERMINALS`].
    open: Vec<Terminal>,
    /// Opens waiting for their folder's real path.
    opening: usize,
    /// The shell `shell` sources run, as the composition root found it; none, no shell.
    shell: Option<Launch>,
    /// What makes this run's terminal ids its own: drawn once from the seeded source.
    epoch: Option<u64>,
    /// Terminals opened so far.
    opened: u64,
}

impl Terminals {
    /// Terminals that run `shell` for a shell source.
    #[must_use]
    pub fn new(shell: Option<Launch>) -> Self {
        Self {
            shell,
            ..Self::default()
        }
    }

    /// How many terminals are open, those being closed counted.
    #[must_use]
    pub fn count(&self) -> usize {
        self.open.len()
    }

    /// What a terminal's PTY said.
    pub(crate) fn heard(&mut self, world: &mut World, id: &TerminalId, event: TerminalEvent) {
        let Some(at) = self.open.iter().position(|terminal| &terminal.id == id) else {
            return;
        };
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        match event {
            TerminalEvent::Output(bytes) => terminal.wrote(world, bytes.as_slice()),
            TerminalEvent::Failed(why) => {
                world.log(Log::new(Level::Warn, "terminal.failed").with("terminal", id.as_str()));
                let line = format!("[localixd] the terminal could not start: {why}\r\n");
                terminal.wrote(world, line.as_bytes());
                let ended = Ended {
                    code: None,
                    signal: None,
                    stopped: false,
                };
                self.end(world, at, ended);
            }
            TerminalEvent::Exited(ended) => self.end(world, at, ended),
        }
    }

    /// The terminal at `at` ended: those attached are told; one being closed is forgotten.
    fn end(&mut self, world: &mut World, at: usize, ended: Ended) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        let closing = terminal.life == Life::Closing;
        world.log(
            Log::new(Level::Info, "terminal.exited")
                .with("terminal", terminal.id.as_str())
                .with("code", ended.code.unwrap_or(-1)),
        );
        terminal.ended(world, ended);
        if closing {
            self.open.remove(at);
        }
    }

    /// The open terminal `id` (not one being closed), if the device of `conn` may reach it.
    fn reach(&self, world: &World, conn: ConnId, id: &TerminalId) -> Result<usize, Error> {
        let at = (self.open.iter())
            .position(|terminal| &terminal.id == id && terminal.life != Life::Closing)
            .ok_or_else(|| missing(id))?;
        let terminal = self.open.get(at).ok_or_else(|| missing(id))?;
        if !terminal.reachable(world, conn) {
            let capability = terminal.need.capability;
            return Err(refusal(RefusalReason::NotGranted, Some(capability)));
        }
        Ok(at)
    }
}

/// `-32602` for a call on a terminal, saying why.
pub(super) fn invalid(id: &TerminalId, reason: &str) -> Error {
    Error::invalid_params().data(json!({ "terminalId": id.as_str(), "reason": reason }))
}

/// `-32602` for a terminal that is not open.
fn missing(id: &TerminalId) -> Error {
    invalid(id, "no such terminal")
}

/// `{}`, the answer of a call that answers nothing.
pub(super) fn empty() -> Value {
    Value::Object(serde_json::Map::new())
}

impl Machine for Terminals {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::Open(params) => self.open(world, from, *params),
            Call::List(_) => self.list(world, from),
            // Leaving is always allowed, and leaving one already gone is done (D6).
            Call::Detach(p) => {
                for terminal in self.open.iter_mut().filter(|t| t.id == p.terminal_id) {
                    terminal.attached.remove(&from.conn);
                }
                world.answer(from.conn, from.req, Ok(empty()));
            }
            call @ (Call::Attach(_) | Call::Input(_) | Call::Resize(_) | Call::Close(_)) => {
                let Some(id) = call.terminal().cloned() else {
                    return;
                };
                match self.reach(world, from.conn, &id) {
                    Ok(at) => self.on_open(world, from, at, call),
                    Err(error) => world.answer(from.conn, from.req, Err(error)),
                }
            }
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        let Waiting::Folder { from, opening } = waiting;
        self.opening = self.opening.saturating_sub(1);
        let folder = match reply {
            Reply::Read(ReadAnswer::Folder(answer)) => {
                crate::files::said::work_folder(&opening.params.cwd, answer)
            }
            Reply::Rpc(Err(error)) => Err(error),
            Reply::Rpc(Ok(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                Err(Error::internal_error().data("an answer of another kind"))
            }
        };
        match folder {
            Ok(real) => self.opened(world, from, real, *opening),
            Err(error) => world.answer(from.conn, from.req, Err(error)),
        }
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, conn: ConnId) {
        for terminal in &mut self.open {
            terminal.attached.remove(&conn);
        }
    }
}
