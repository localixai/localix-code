//! The terminals family's calls carried out: `open` (bounded, its source read, then its folder's
//! real path, then its screen made and its PTY asked for), `list`, and a call on an open terminal
//! once it is reached (S1): attach with the whole screen, input, resize, scroll, close.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_contracts::ext::terminals::{TerminalsListResult, TerminalsOpenParams};
use localixd_contracts::ids::TerminalId;
use localixd_vt::{CellPixels, Engine, Frame, Ghostty, ScrollTo};
use serde_json::json;

use super::screen::Screen;
use super::source::run_of;
use super::terminal::{Life, Terminal};
use super::{Call, HARNESS_NEEDS, Opening, TERMINALS, Terminals, Waiting};
use super::{empty, invalid, need_of, typed};
use crate::io::{Bytes, ReadCall, TerminalCall, TerminalOpen, TerminalSize};
use crate::machine::{self, Caller};
use crate::{Level, Log, World};

impl Terminals {
    /// `open`, its folder read: its screen is made, its PTY asked for and the opener views it.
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
        let Opening { params, run, .. } = opening;
        let size = size(params.cols.get(), params.rows.get());
        let made = Ghostty::new(size.rows, size.cols)
            .and_then(|screen| Ok((Engine::view(&screen)?, screen)));
        let Ok((view, screen)) = made else {
            let error = Error::internal_error().data(json!({
                "reason": "the terminal's screen could not be made",
            }));
            return world.answer(from.conn, from.req, Err(error));
        };
        let epoch = *self.epoch.get_or_insert_with(|| world.random());
        self.opened = self.opened.saturating_add(1);
        let id = TerminalId::new(format!("{epoch:016x}-{}", self.opened));
        let need = need_of(HARNESS_NEEDS, &params.source, Some(real.clone()));
        world.terminal(TerminalCall::Open(Box::new(TerminalOpen {
            id: id.clone(),
            argv: run.argv,
            cwd: real.clone(),
            env: run.env,
            size,
        })));
        world.log(Log::new(Level::Info, "terminal.opened").with("terminal", id.as_str()));
        let mut terminal = Terminal {
            id: id.clone(),
            source: params.source,
            cwd: real,
            cols: params.cols,
            rows: params.rows,
            need,
            opener: device,
            screen,
            view,
            frame: Frame::default(),
            drawn: Screen::default(),
            viewers: BTreeMap::new(),
            changed: false,
            life: Life::Running,
        };
        let result = TerminalsOpenResult {
            terminal_id: id,
            meta: None,
        };
        world.answer_with(from.conn, from.req, &result);
        terminal.view(world, from.conn);
        self.open.push(terminal);
    }

    /// A call on an open terminal, once it is reached.
    pub(super) fn on_open(&mut self, world: &mut World, from: Caller, at: usize, call: Call) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        let answer = match call {
            Call::Attach(_) => {
                world.answer(from.conn, from.req, Ok(empty()));
                terminal.view(world, from.conn);
                return terminal.tell_exited(world, from.conn);
            }
            Call::Input(p) => match terminal.life {
                Life::Running => {
                    let bytes = typed::bytes(&mut terminal.screen, &p.events);
                    // Typing brings the history back to the screen, as at a terminal.
                    terminal.screen.scroll_to(ScrollTo::Bottom);
                    if !bytes.is_empty() {
                        world.terminal(TerminalCall::Input(terminal.id.clone(), Bytes::new(bytes)));
                    }
                    world.answer(from.conn, from.req, Ok(empty()));
                    return self.changed(world, at);
                }
                Life::Ended(_) | Life::Closing => Err(invalid(&p.terminal_id, "it has ended")),
            },
            Call::Resize(p) => {
                let size = size(p.cols.get(), p.rows.get());
                if terminal
                    .screen
                    .resize(size.rows, size.cols, CellPixels::default())
                    .is_err()
                {
                    return world.answer(
                        from.conn,
                        from.req,
                        Err(invalid(&p.terminal_id, "the screen refused that size")),
                    );
                }
                (terminal.cols, terminal.rows) = (p.cols, p.rows);
                if terminal.life == Life::Running {
                    world.terminal(TerminalCall::Resize(terminal.id.clone(), size));
                }
                world.answer(from.conn, from.req, Ok(empty()));
                return self.changed(world, at);
            }
            Call::Scroll(p) => {
                let by = isize::try_from(i64::from(p.by)).unwrap_or(0);
                terminal.screen.scroll(by);
                world.answer(from.conn, from.req, Ok(empty()));
                return self.changed(world, at);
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
        let Some(cwd) = (params.cwd.clone()).or_else(|| run.env.get("HOME").cloned()) else {
            let error = Error::invalid_params().data(json!({
                "reason": "no home is known to run it in: name a folder (cwd)",
            }));
            return world.answer(from.conn, from.req, Err(error));
        };
        self.opening = self.opening.saturating_add(1);
        let opening = Box::new(Opening {
            cwd: cwd.clone(),
            params,
            run,
        });
        let waiting = machine::Waiting::Terminals(Waiting::Folder { from, opening });
        world.read(ReadCall::Folder(cwd), waiting);
    }

    /// `list`: the terminals the device may reach, oldest first.
    pub(super) fn list(&self, world: &mut World, from: Caller) {
        let terminals = (self.open.iter())
            .filter(|terminal| terminal.life != Life::Closing)
            .filter(|terminal| terminal.reachable(world, from.conn))
            .map(Terminal::entry)
            .collect();
        let result = TerminalsListResult {
            terminals,
            meta: None,
        };
        world.answer_with(from.conn, from.req, &result);
    }
}

/// A size in cells as the PTY and the screen take it; a cell count is at most 1000 on the wire.
fn size(cols: u64, rows: u64) -> TerminalSize {
    TerminalSize {
        cols: u16::try_from(cols).unwrap_or(u16::MAX),
        rows: u16::try_from(rows).unwrap_or(u16::MAX),
    }
}
