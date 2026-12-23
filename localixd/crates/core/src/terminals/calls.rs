//! The terminals family's calls carried out: `open` (bounded, its source read, then its folder's
//! real path, then its screen made, what a client restores shown on it, and its PTY asked for),
//! `list`, and a call on an open terminal once it is reached (S1): attach with the whole screen,
//! input, resize, clear its history, close; what a viewer does with its own view is
//! `viewing.rs`.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminal_input::TerminalsInputParams;
use localixd_contracts::ext::terminals::TerminalsOpenResult;
use localixd_contracts::ext::terminals::{TerminalsListResult, TerminalsOpenParams};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::time::Now;
use localixd_vt::{CellPixels, Engine, Frame, Ghostty, Refused};
use serde_json::json;

use super::environment::restored;
use super::records::Records;
use super::regrant::denied;
use super::screen::Ids;
use super::settle::Pace;
use super::source::{Asked, run_of};
use super::terminal::{Command, Life, Terminal};
use super::waits::Waits;
use super::{Call, HARNESS_NEEDS, Opening, Terminals, Waiting};
use super::{empty, invalid, typed};
use crate::access::need_of;
use crate::io::{Bytes, ReadCall, TerminalCall, TerminalOpen, TerminalSize};
use crate::machine::{self, Caller};
use crate::{Level, Log, World};

impl Terminals {
    /// `open`, its folder read: refused when the device's grant denies it by now, else its screen
    /// is made, its PTY asked for and the opener views it.
    pub(super) fn opened(
        &mut self,
        world: &mut World,
        from: Caller,
        real: String,
        opening: Opening,
    ) {
        let Some(peer) = world.peers().get(from.conn) else {
            return;
        };
        let need = need_of(HARNESS_NEEDS, &opening.params.source, Some(real.clone()));
        if let Some(error) = denied(peer.grant(), &need) {
            return world.answer(from.conn, from.req, Err(error));
        }
        let device = peer.grant().device.clone();
        let Opening {
            params,
            run,
            restored,
            ..
        } = opening;
        let size = size(params.cols.get(), params.rows.get(), CellPixels::default());
        let screen = self.screen(size, restored.as_deref(), world.now());
        let made = screen.and_then(|screen| Ok((Engine::view(&screen)?, screen)));
        let Ok((view, screen)) = made else {
            let error = Error::internal_error().data(json!({
                "reason": "the terminal's screen could not be made",
            }));
            return world.answer(from.conn, from.req, Err(error));
        };
        let epoch = *self.epoch.get_or_insert_with(|| world.random());
        self.opened = self.opened.saturating_add(1);
        let id = TerminalId::new(format!("{epoch:016x}-{}", self.opened));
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
            opened_by: from.conn,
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
            pace: Pace::default(),
            pid: None,
            cell: CellPixels::default(),
        };
        let result = TerminalsOpenResult {
            terminal_id: id,
            flow: run.flow.map(Into::into),
            meta: None,
        };
        world.answer_with(from.conn, from.req, &result);
        terminal.view(world, from.conn);
        self.open.push(terminal);
    }

    /// A new terminal's screen, its history bounded and what it held before shown on it: faint
    /// until its program writes, and text alone, so nothing in it asks the screen anything.
    fn screen(
        &self,
        size: TerminalSize,
        restored: Option<&[u8]>,
        now: Now,
    ) -> Result<Ghostty, Refused> {
        let mut screen = Ghostty::new(size.rows, size.cols)?;
        let limits = self.limits;
        Engine::keep_history(&mut screen, limits.history_lines, limits.history_bytes)?;
        if let Some(restored) = restored {
            Engine::feed(&mut screen, restored, now);
        }
        Ok(screen)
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
                // A cell's size, when a client says it, is kept for the next that does not.
                if let (Some(width), Some(height)) = (p.cell_width, p.cell_height) {
                    terminal.cell = CellPixels {
                        width: u32::try_from(width.get()).unwrap_or(u32::MAX),
                        height: u32::try_from(height.get()).unwrap_or(u32::MAX),
                    };
                }
                let size = size(p.cols.get(), p.rows.get(), terminal.cell);
                if terminal
                    .screen
                    .resize(size.rows, size.cols, terminal.cell)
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
            Call::Clear(_) => {
                // Its history goes and the screen stays: every viewer is sent its view whole.
                Engine::clear_history(&mut terminal.screen);
                for viewer in terminal.viewers.values_mut() {
                    viewer.full = true;
                }
                terminal.rendered = None;
                world.answer(from.conn, from.req, Ok(empty()));
                return terminal.send_frames(world);
            }
            Call::Close(_) => {
                if terminal.life == Life::Running {
                    terminal.close(world);
                } else {
                    self.open.remove(at);
                }
                Ok(empty())
            }
            Call::Open(_)
            | Call::List(_)
            | Call::Follow(_)
            | Call::Unfollow(_)
            | Call::Detach(_)
            | Call::OfProcess(_) => Ok(empty()),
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
                    terminal.typed_now(&typed.bytes);
                    let bytes = Bytes::new(typed.bytes);
                    world.terminal(TerminalCall::Input(terminal.id.clone(), bytes));
                    terminal.typed = true;
                }
                world.answer(from.conn, from.req, Ok(empty()));
                terminal.send_frames(world);
            }
            Life::Ended(_) | Life::Closing => {
                let error = invalid(&p.terminal_id, "it has ended");
                world.answer(from.conn, from.req, Err(error));
            }
        }
    }

    /// `open`: bounded (`room.rs`), its source read, then its folder's real path asked for.
    pub(super) fn open(&mut self, world: &mut World, from: Caller, params: TerminalsOpenParams) {
        if let Err(error) = self.room(world) {
            return world.answer(from.conn, from.req, Err(error));
        }
        // A client on this machine signs in by its browser; one elsewhere by a code (`flows.rs`).
        let here = (world.peers().get(from.conn)).is_some_and(|peer| peer.grant().device.is_here());
        let env = params.env.as_deref();
        let asked = Asked {
            env,
            flow: params.flow,
            here,
        };
        let run = match run_of(&params.source, asked, world.pool(), self.shell.as_ref()) {
            Ok(run) => run,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let restored = match params.restore.as_deref().map(restored).transpose() {
            Ok(restored) => restored,
            Err(reason) => {
                let error = Error::invalid_params().data(json!({ "reason": reason }));
                return world.answer(from.conn, from.req, Err(error));
            }
        };
        let Some(cwd) = (params.cwd.clone()).or_else(|| self.home.clone()) else {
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
            restored,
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

/// A size in cells as the PTY and the screen take it, with a cell's in pixels (0, not said); a
/// count is at most 1000 on the wire.
fn size(cols: u64, rows: u64, cell: CellPixels) -> TerminalSize {
    TerminalSize {
        cols: u16::try_from(cols).unwrap_or(u16::MAX),
        rows: u16::try_from(rows).unwrap_or(u16::MAX),
        cell_width: u16::try_from(cell.width).unwrap_or(u16::MAX),
        cell_height: u16::try_from(cell.height).unwrap_or(u16::MAX),
    }
}
