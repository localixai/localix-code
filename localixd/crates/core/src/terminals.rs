//! Terminals the daemon keeps open (`_ai.localix/terminals/*`): a program in a pseudo-terminal of
//! its own, which clients open, view from any device, type into, resize, scroll and close. The
//! core keeps each one's state and its screen (`terminal.rs`: `vt`'s engine, fed every byte the
//! program writes, answering the program's own queries), and sends each viewer the rows that
//! changed (`frames.rs`, `screen.rs`). It asks the shell to drive the PTY
//! ([`Effect::Terminal`](crate::Effect::Terminal)), hearing back its output and end
//! ([`Input::Terminal`](crate::Input::Terminal)). What a person types is encoded as the program
//! asked (`typed.rs`). What a source runs is data (`source.rs`, D1). A caller waits for what it
//! needs (`waits.rs`, `settle.rs`), and finds the terminal a process runs in (`process.rs`).
//!
//! What its program says beyond the screen (a title, its folder, the bell, a copy, a note, its
//! status, its shell's steps) is told its viewers as notifications of their own (`said.rs`).
//!
//! Access (S1): `open` passes the gate by its source's need; a call on an open terminal is
//! decided here, against the terminal's own need (the device that opened it passes where its grant
//! asks too);
//! a harness's sign-in is reached by the connection that opened it alone, and ends with it
//! (`alone.rs`). A connection going away otherwise only stops viewing (D6). Everything is bounded (S6): [`TERMINALS`]
//! running at once, an ended one let go of for a new one (`room.rs`), each screen's history by
//! the engine, what one `input` carries by the contract.

mod alone;
mod call;
mod calls;
mod environment;
mod frames;
mod looks;
mod process;
mod reached;
mod reads;
mod records;
mod regrant;
mod room;
mod said;
mod screen;
mod settle;
mod settling;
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
mod typed;
mod view;
mod viewing;
mod waits;

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::TerminalsOpenParams;
use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

pub use call::Call;
pub use frames::FRAME_MS;
pub use process::LINEAGE;
pub use source::{Marks, Shell, TERM, need_of};

use self::source::Run;
use self::terminal::{Life, Terminal};
use crate::access::refusal;
use crate::input::Ended;
use crate::io::{Bytes, ReadAnswer, TerminalCall, TerminalEvent};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, Level, Log, World};
use localixd_vt::Engine;

/// The most terminals running at once, those still opening or being closed counted, unless
/// `daemon.toml` says; one whose program ended holds no place (`room.rs`).
pub const TERMINALS: usize = 16;
/// The rows of history each terminal keeps above its screen, unless `daemon.toml` says.
pub const HISTORY_LINES: usize = 10_000;
/// The most bytes that history takes, whichever limit comes first, unless `daemon.toml` says.
pub const HISTORY_BYTES: usize = 16 << 20;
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
    /// The chain of a process `ofProcess` names (`process.rs`).
    Lineage {
        /// Who asked.
        from: Caller,
    },
}

/// What the terminals family has due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The viewers of the terminals whose screen changed are sent their frames.
    Frames,
    /// The wait with this key ran out of time (`waits.rs`).
    Wait(u64),
}

/// A terminal asked for while its folder is read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opening {
    /// The folder it runs in: the one named, else its harness's home.
    cwd: String,
    params: TerminalsOpenParams,
    run: Run,
    /// What a client restores, as the screen is fed it before its program writes.
    restored: Option<Vec<u8>>,
}

/// How many terminals may run at once and how much history each keeps (S6): the
/// daemon's own, or what `daemon.toml`'s `[terminals]` says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TerminalLimits {
    /// Running at once, those still opening or being closed counted (`room.rs`).
    pub open: usize,
    /// Rows of history above each screen.
    pub history_lines: usize,
    /// Bytes that history takes, whichever limit comes first.
    pub history_bytes: usize,
}

impl Default for TerminalLimits {
    fn default() -> Self {
        Self {
            open: TERMINALS,
            history_lines: HISTORY_LINES,
            history_bytes: HISTORY_BYTES,
        }
    }
}

/// The terminals family's machine.
#[derive(Debug, Default)]
pub struct Terminals {
    /// The open terminals, oldest first; at most `limits.open`, ended ones counted.
    open: Vec<Terminal>,
    /// How many may be open, and the history each keeps.
    limits: TerminalLimits,
    /// Opens waiting for their folder's real path.
    opening: usize,
    /// What `shell` sources run, as the composition root found it; none, no shell.
    shell: Option<Shell>,
    /// The person's home, where a terminal opened with no folder starts: data from the
    /// composition root, which knows how this system names it (R6); none, such an open is refused.
    home: Option<String>,
    /// What makes this run's terminal ids its own: drawn once from the seeded source.
    epoch: Option<u64>,
    /// Terminals opened so far.
    opened: u64,
    /// Waits begun so far: the next one's key.
    waited: u64,
    /// When [`Due::Frames`] is armed; none, not armed.
    due: Option<localixd_contracts::time::Now>,
}

impl Terminals {
    /// Terminals that run `shell` for a shell source.
    #[must_use]
    pub fn new(shell: Option<Shell>) -> Self {
        Self {
            shell,
            ..Self::default()
        }
    }

    /// Its limits become `limits`, for the terminals opened from now on.
    pub fn limit(&mut self, limits: TerminalLimits) {
        self.limits = limits;
    }

    /// Runs `shell` for a shell source from now on; none, such a terminal is refused.
    pub fn run_shell(&mut self, shell: Option<Shell>) {
        self.shell = shell;
    }

    /// Terminals opened with no folder start in `home` from now on; none, such an open is refused.
    pub fn start_in(&mut self, home: Option<String>) {
        self.home = home;
    }

    /// How many terminals are kept, those being closed and those ended counted.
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
            TerminalEvent::Output(bytes) => {
                Engine::feed(&mut terminal.screen, bytes.as_slice(), world.now());
                terminal.pace.output(world.now());
                for viewer in terminal.viewers.values_mut() {
                    viewer.output_came();
                }
                // What the program asked of its terminal (where the cursor is, what terminal it
                // is) is answered by the screen, whoever views it.
                let replies = Engine::replies(&mut terminal.screen);
                if !replies.is_empty() {
                    let reply = TerminalCall::Input(id.clone(), Bytes::new(replies));
                    world.terminal(reply);
                }
                terminal.hear(world);
                terminal.met_by_screen(world);
                terminal.settle(world);
                // The first output after a client typed is its echo: drawn at once.
                if std::mem::take(&mut terminal.typed) {
                    return self.at_once(world, at);
                }
                self.changed(world, at);
            }
            TerminalEvent::Failed(why) => {
                world.log(Log::new(Level::Warn, "terminal.failed").with("terminal", id.as_str()));
                let line = format!("[localixd] the terminal could not start: {why}\r\n");
                Engine::feed(&mut terminal.screen, line.as_bytes(), world.now());
                terminal.changed = true;
                let ended = Ended {
                    code: None,
                    signal: None,
                    stopped: false,
                };
                self.end(world, at, ended);
            }
            TerminalEvent::Exited(ended) => self.end(world, at, ended),
            TerminalEvent::Foreground(front) => {
                terminal.typing_now(world, front.typing);
                terminal.fronted(world, front);
            }
            TerminalEvent::Started(pid) => terminal.pid = Some(pid),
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
        // A terminal a client closed ends by that close (SIGHUP): its program's code is the
        // signal's echo, not news, so it is told closed (`stopped`), with no code or signal.
        let ended = if closing { Ended::CLOSED } else { ended };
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
            return Err(match world.peers().get(conn) {
                Some(peer) => regrant::refused(peer.grant(), &terminal.need),
                None => refusal(RefusalReason::NotGranted, Some(terminal.need.capability)),
            });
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
    type Due = Due;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::Open(params) => self.open(world, from, *params),
            Call::List(_) => self.list(world, from),
            // Following only hears; every word is still told by each terminal's own reach (S1).
            Call::Follow(_) | Call::Unfollow(_) => {
                let on = matches!(call, Call::Follow(_));
                world.peers.follow_terminals(from.conn, on);
                world.answer(from.conn, from.req, Ok(empty()));
            }
            Call::OfProcess(p) => Self::of_process(world, from, &p),
            // Leaving is always allowed, and leaving one already gone is done (D6).
            Call::Detach(p) => {
                for terminal in self.open.iter_mut().filter(|t| t.id == p.terminal_id) {
                    terminal.unview(from.conn);
                }
                world.answer(from.conn, from.req, Ok(empty()));
            }
            call @ (Call::Attach(_)
            | Call::Input(_)
            | Call::Resize(_)
            | Call::Scroll(_)
            | Call::ScrollTo(_)
            | Call::Select(_)
            | Call::Copy(_)
            | Call::Find(_)
            | Call::LinkAt(_)
            | Call::Text(_)
            | Call::Snapshot(_)
            | Call::Wait(_)
            | Call::Close(_)
            | Call::Clear(_)) => {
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
        let (from, opening) = match waiting {
            Waiting::Folder { from, opening } => (from, opening),
            Waiting::Lineage { from } => return self.of_lineage(world, from, reply),
        };
        self.opening = self.opening.saturating_sub(1);
        let folder = match reply {
            // The folder the call named, as access decided on it; a sign-in that named none runs
            // in the home.
            Reply::Read(ReadAnswer::Folder(answer)) => match &opening.params.cwd {
                Some(cwd) => crate::files::said::same_folder(cwd, answer),
                None => crate::files::said::work_folder(&opening.cwd, answer),
            },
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

    fn due(&mut self, world: &mut World, due: Due) {
        match due {
            Due::Frames => self.frames_due(world),
            Due::Wait(key) => self.wait_due(world, key),
        }
    }

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        for terminal in &mut self.open {
            terminal.unview(conn);
            terminal.unwait(world, conn);
        }
        self.forsaken(world, conn);
    }
}
