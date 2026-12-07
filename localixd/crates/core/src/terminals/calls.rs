//! The terminals family's calls carried out: `open` (bounded, its source read, then its folder's
//! real path, then its screen made and its PTY asked for), `list`, and a call on an open terminal
//! once it is reached (S1): attach with the whole screen, input, resize, close; what a viewer does
//! with its own view is `viewing.rs`.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminal_input::TerminalsInputParams;
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_contracts::ext::terminals::{TerminalsListResult, TerminalsOpenParams};
use localixd_contracts::ids::TerminalId;
use localixd_vt::{CellPixels, Engine, Frame, Ghostty};
use serde_json::json;

use super::records::Records;
use super::screen::Ids;
use super::source::run_of;
use super::terminal::{Command, Life, Terminal};
use super::waits::Waits;
use super::{Call, HARNESS_NEEDS, Opening, Terminals, Waiting};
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
        let limits = self.limits;
        let made = Ghostty::new(size.rows, size.cols)
            .and_then(|mut screen| {
                Engine::keep_history(&mut screen, limits.history_lines, limits.history_bytes)?;
                Ok(screen)
            })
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
            shown: None,
            rendered: None,
            ids: Ids::default(),
            held: false,
            typed: false,
            viewers: BTreeMap::new(),
            changed: false,
            life: Life::Running,
            title: None,
            folder: None,
            records: Records::default(),
            command: Command::Idle,
            focused: None,
            foreground: None,
            waits: Waits::default(),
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
            Call::Input(p) => return self.input(world, from, at, &p),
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
                return self.at_once(world, at);
            }
            call @ (Call::Scroll(_)
            | Call::ScrollTo(_)
            | Call::Select(_)
            | Call::Copy(_)
            | Call::Find(_)
            | Call::LinkAt(_)) => return self.on_view(world, from, at, call),
            call @ (Call::Text(_) | Call::Snapshot(_) | Call::Wait(_)) => {
                return self.on_read(world, from, at, call);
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

    /// `input` on the open terminal at `at`: encoded as its program asked and sent to it.
    fn input(&mut self, world: &mut World, from: Caller, at: usize, p: &TerminalsInputParams) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        match terminal.life {
            Life::Running => {
                let typed = typed::typed(&mut terminal.screen, &p.events, &mut terminal.held);
                // Typing brings the typist's view back to the screen, as at a terminal; a
                // wheel the program does not take moves it.
                match typed.focus {
                    Some(true) => terminal.focused = Some(from.conn),
                    Some(false) if terminal.focused == Some(from.conn) => {
                        terminal.focused = None;
                    }
                    Some(false) | None => {}
                }
                if typed.typing || typed.focus == Some(true) {
                    terminal.seen(world);
                }
                if let Some(viewer) = terminal.viewers.get_mut(&from.conn) {
                    if typed.typing {
                        viewer.scroll_to(&terminal.screen, None);
                    }
                    if typed.scroll != 0 {
                        let by = i64::try_from(typed.scroll).unwrap_or(0);
                        viewer.scroll_by(&terminal.screen, by);
                    }
                }
                if !typed.bytes.is_empty() {
                    let bytes = Bytes::new(typed.bytes);
                    world.terminal(TerminalCall::Input(terminal.id.clone(), bytes));
                    terminal.typed = true;
                }
                world.answer(from.conn, from.req, Ok(empty()));
                self.at_once(world, at);
            }
            Life::Ended(_) | Life::Closing => {
                let error = invalid(&p.terminal_id, "it has ended");
                world.answer(from.conn, from.req, Err(error));
            }
        }
    }

    /// `open`: bounded, its source read, then its folder's real path asked for.
    pub(super) fn open(&mut self, world: &mut World, from: Caller, params: TerminalsOpenParams) {
        let most = self.limits.open;
        if self.open.len().saturating_add(self.opening) >= most {
            let error = Error::internal_error().data(json!({
                "reason": format!("at most {most} terminals are open at once: close one"),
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
