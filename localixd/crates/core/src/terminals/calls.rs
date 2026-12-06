//! The terminals family's calls carried out: `open` (bounded, its source read, then its folder's
//! real path, then the PTY asked for), `list`, and a call on an open terminal once it is reached
//! (S1): attach with its replay, input, resize, close.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::{TerminalsAttachResult, TerminalsListResult};
use localixd_contracts::ext::terminals::{TerminalsOpenParams, TerminalsOpenResult};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::wire::Count;
use serde_json::json;

use super::source::run_of;
use super::terminal::{Life, Terminal};
use super::{Call, HARNESS_NEEDS, INPUT, KEPT, Opening, Ring, TERMINALS, Terminals, Waiting};
use super::{empty, invalid, need_of};
use crate::io::{Bytes, ReadCall, TerminalCall, TerminalOpen, TerminalSize};
use crate::machine::{self, Caller};
use crate::{Level, Log, World};

impl Terminals {
    /// `open`, its folder read: the terminal is made, its PTY asked for and the opener attached.
    pub(super) fn opened(
        &mut self,
        world: &mut World,
        from: Caller,
        real: String,
        opening: Opening,
    ) {
        let Some(device) = world
            .peers()
            .get(from.conn)
            .map(|p| p.grant().device.clone())
        else {
            return;
        };
        let epoch = *self.epoch.get_or_insert_with(|| world.random());
        self.opened = self.opened.saturating_add(1);
        let id = TerminalId::new(format!("{epoch:016x}-{}", self.opened));
        let Opening { params, run } = opening;
        let need = need_of(HARNESS_NEEDS, &params.source, Some(real.clone()));
        let size = size(params.cols.get(), params.rows.get());
        world.terminal(TerminalCall::Open(Box::new(TerminalOpen {
            id: id.clone(),
            argv: run.argv,
            cwd: real.clone(),
            env: run.env,
            size,
        })));
        world.log(Log::new(Level::Info, "terminal.opened").with("terminal", id.as_str()));
        self.open.push(Terminal {
            id: id.clone(),
            source: params.source,
            cwd: real,
            cols: params.cols,
            rows: params.rows,
            need,
            opener: device,
            attached: std::iter::once(from.conn).collect(),
            ring: Ring::new(KEPT),
            life: Life::Running,
        });
        let result = TerminalsOpenResult {
            terminal_id: id,
            meta: None,
        };
        world.answer_with(from.conn, from.req, &result);
    }

    /// A call on an open terminal, once it is reached.
    pub(super) fn on_open(&mut self, world: &mut World, from: Caller, at: usize, call: Call) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        let answer = match call {
            Call::Attach(p) => {
                terminal.attached.insert(from.conn);
                let since = terminal.ring.since(p.cursor.map(Count::get));
                let result = Count::new(since.from).map(|cursor| TerminalsAttachResult {
                    cursor,
                    truncated: since.truncated,
                    meta: None,
                });
                match result {
                    Ok(result) => world.answer_with(from.conn, from.req, &result),
                    Err(_) => world.answer(from.conn, from.req, Err(Error::internal_error())),
                }
                return terminal.replay(world, from.conn, since);
            }
            Call::Input(p) if p.data.as_bytes().len() > INPUT => {
                Err(invalid(&p.terminal_id, "at most 64 KiB are typed at once"))
            }
            Call::Input(p) => match terminal.life {
                Life::Running => {
                    let bytes = Bytes::new(p.data.into_bytes());
                    world.terminal(TerminalCall::Input(terminal.id.clone(), bytes));
                    Ok(empty())
                }
                Life::Ended(_) | Life::Closing => Err(invalid(&p.terminal_id, "it has ended")),
            },
            Call::Resize(p) => {
                (terminal.cols, terminal.rows) = (p.cols, p.rows);
                if terminal.life == Life::Running {
                    let size = size(p.cols.get(), p.rows.get());
                    world.terminal(TerminalCall::Resize(terminal.id.clone(), size));
                }
                Ok(empty())
            }
            Call::Close(_) => {
                if terminal.life == Life::Running {
                    world.terminal(TerminalCall::Close(terminal.id.clone()));
                    terminal.life = Life::Closing;
                } else {
                    self.open.remove(at);
                }
                Ok(empty())
            }
            Call::Open(_) | Call::List(_) | Call::Detach(_) => Ok(empty()),
        };
        world.answer(from.conn, from.req, answer);
    }

    /// `open`: bounded, its source read, then its folder's real path asked for.
    pub(super) fn open(&mut self, world: &mut World, from: Caller, params: TerminalsOpenParams) {
        if self.open.len().saturating_add(self.opening) >= TERMINALS {
            let error = Error::internal_error().data(json!({
                "reason": "at most 16 terminals are open at once: close one",
            }));
            return world.answer(from.conn, from.req, Err(error));
        }
        let run = match run_of(&params.source, world.pool(), self.shell.as_ref()) {
            Ok(run) => run,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        self.opening = self.opening.saturating_add(1);
        let cwd = params.cwd.clone();
        let opening = Box::new(Opening { params, run });
        let waiting = machine::Waiting::Terminals(Waiting::Folder { from, opening });
        world.read(ReadCall::Folder(cwd), waiting);
    }

    /// `list`: the terminals the device may reach, oldest first.
    pub(super) fn list(&self, world: &mut World, from: Caller) {
        let terminals = (self.open.iter())
            .filter(|terminal| terminal.life != Life::Closing)
            .filter(|terminal| terminal.reachable(world, from.conn))
            .filter_map(Terminal::entry)
            .collect();
        let result = TerminalsListResult {
            terminals,
            meta: None,
        };
        world.answer_with(from.conn, from.req, &result);
    }
}

/// A size in cells as the PTY takes it; a cell count is at most 1000 on the wire.
fn size(cols: u64, rows: u64) -> TerminalSize {
    TerminalSize {
        cols: u16::try_from(cols).unwrap_or(u16::MAX),
        rows: u16::try_from(rows).unwrap_or(u16::MAX),
    }
}
