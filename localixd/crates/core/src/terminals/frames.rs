//! When a terminal's viewers are sent its screen. A program's output changes the screen; the
//! frames go at one due moment [`FRAME_MS`] later, so a burst of output is one frame per viewer
//! and not one per read. A program that holds its frame back (synchronized output) is drawn when
//! it lets go, or when the engine's hold runs out (`Engine::hold_due`). One due moment for the
//! whole family, armed by an event and taken when it comes (E5): nothing is drawn while nothing
//! changes.

use std::time::Duration;

use localixd_contracts::json::Json;
use localixd_contracts::time::Now;
use localixd_vt::{Engine, View};

use localixd_contracts::ext::terminal_frame::TerminalFrame;
use localixd_contracts::ext::terminals::TerminalEnd;

use super::screen::Changed;
use super::terminal::Terminal;
use super::view::Look;
use super::{Due, Terminals};
use crate::machine;
use crate::{ConnId, World};

/// How long after a change its frame is sent: a frame at most every 16 ms, 60 a second.
pub const FRAME_MS: u64 = 16;

/// `_ai.localix/terminals/frame`.
const FRAME: &str = "_ai.localix/terminals/frame";

/// Shared inputs and serialized-frame cache for viewers in the same `Look` group.
struct GroupFrame {
    look: Look,
    drawn: bool,
    ended: Option<TerminalEnd>,
    share: bool,
    cached: Option<(TerminalFrame, Json)>,
}

impl Terminal {
    /// Draws what changed on its screen and sends each viewer that may reach it the rows that
    /// changed of its own view, or the whole screen when it is to have it. Viewers with the same
    /// look (first row, selection) share one drawing; a look other than the drawer's last is
    /// drawn whole. While its program holds the frame back, only a viewer that has not been
    /// drawn its look is. A viewer that may not reach it now is sent nothing, and the whole
    /// screen once it may.
    pub(super) fn send_frames(&mut self, world: &mut World) {
        let held = Engine::synchronized(&self.screen);
        let output = self.changed && !held;
        if !held {
            self.changed = false;
        }
        let ended = self.end();
        let mut looks: Vec<(Look, ConnId)> = Vec::with_capacity(self.viewers.len());
        let conns: Vec<ConnId> = self.viewers.keys().copied().collect();
        for conn in conns {
            let reachable = self.reachable(world, conn);
            let Some(viewer) = self.viewers.get_mut(&conn) else {
                continue;
            };
            if reachable {
                looks.push((viewer.look(&self.screen), conn));
            } else {
                viewer.full = true;
            }
        }
        looks.sort_unstable();
        for group in looks.chunk_by(|a, b| a.0 == b.0) {
            let Some(&(look, _)) = group.first() else {
                continue;
            };
            let fresh = (group.iter())
                .filter_map(|(_, conn)| self.viewers.get(conn))
                .any(|viewer| viewer.redraw || viewer.drawn != Some(look));
            let drawn = (output || fresh) && self.draw(look, fresh);
            let mut pass = GroupFrame {
                look,
                drawn,
                ended,
                share: group.len() > 1,
                cached: None,
            };
            for &(_, conn) in group {
                self.send_to(world, conn, &mut pass);
            }
        }
    }

    /// The engine set to `look` and drawn, whole when `whole` or when its drawer last drew
    /// another look; whether anything was drawn.
    fn draw(&mut self, look: Look, whole: bool) -> bool {
        self.show(look);
        let whole = whole || self.rendered != Some(look);
        self.rendered = Some(look);
        self.view.frame(&self.screen, &mut self.frame, whole)
    }

    /// Sends `conn` what changed of its view, drawn with `pass.look` (when `pass.drawn`, the
    /// frame holds it), or the whole of what it was last sent when it is to have the whole
    /// screen. Reuses the serialized params across viewers in the same `Look` group whose frame
    /// matches.
    fn send_to(&mut self, world: &mut World, conn: ConnId, pass: &mut GroupFrame) {
        let Some(viewer) = self.viewers.get_mut(&conn) else {
            return;
        };
        let mut changed = Changed::default();
        if pass.drawn {
            let bar = self.screen.scrollbar();
            let top = pass.look.top.unwrap_or(bar.total.saturating_sub(bar.len));
            (self.frame.matches, self.frame.current) = viewer.marks(&self.screen, top);
            self.frame.found = viewer.found();
            changed = viewer.screen.update(&self.frame, &mut self.ids);
            viewer.drawn = Some(pass.look);
            viewer.redraw = false;
        }
        let only = match (viewer.full || changed.size, changed.any()) {
            (true, _) => None,
            (false, true) => Some(&changed.rows),
            (false, false) => return,
        };
        let Some(message) = viewer
            .screen
            .message(&self.id, only, &mut viewer.told, pass.ended)
        else {
            return;
        };
        viewer.full = false;
        let params = if let Some((prev, params)) = pass.cached.as_ref()
            && *prev == message
        {
            params.clone()
        } else if let Ok(params) = world.written(&message) {
            if pass.share {
                pass.cached = Some((message, params.clone()));
            }
            params
        } else {
            return;
        };
        world.notify(conn, FRAME, params);
    }

    /// When its viewers are next to be sent a frame: soon after a change, or when the frame
    /// its program holds is let go of; none while nothing changed.
    fn next_frame(&self, now: Now) -> Option<Now> {
        if !self.changed {
            return None;
        }
        if self.screen.synchronized() {
            return self.screen.hold_due();
        }
        Some(now.after(Duration::from_millis(FRAME_MS)))
    }
}

impl Terminals {
    /// The screen of the terminal at `at` may have changed because a client acted on it (typed,
    /// scrolled, resized) or its program answered that: its viewers are sent it now, not at the
    /// next due moment, unless its program holds the frame back. The due moment still bounds a
    /// burst of output after it.
    pub(super) fn at_once(&mut self, world: &mut World, at: usize) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        terminal.changed = true;
        if Engine::synchronized(&terminal.screen) {
            return self.changed(world, at);
        }
        terminal.send_frames(world);
    }

    /// The screen of the terminal at `at` changed: its viewers are sent a frame at the next due
    /// moment, armed now if it is earlier than the one armed.
    pub(super) fn changed(&mut self, world: &mut World, at: usize) {
        let now = world.now();
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        terminal.changed = true;
        let Some(next) = terminal.next_frame(now) else {
            return;
        };
        if self.due.is_none_or(|armed| next < armed) {
            self.due = Some(next);
            world.arm(next, machine::Due::Terminals(Due::Frames));
        }
    }

    /// The due moment came: every terminal whose screen changed and whose program holds nothing
    /// back sends its frames; one still held arms the next moment.
    pub(super) fn frames_due(&mut self, world: &mut World) {
        let now = world.now();
        self.due = None;
        for terminal in &mut self.open {
            if terminal.screen.let_go_if_due(now) {
                terminal.changed = true;
            }
            if terminal.changed && !Engine::synchronized(&terminal.screen) {
                terminal.send_frames(world);
            }
        }
        let next = (self.open.iter())
            .filter_map(|terminal| terminal.next_frame(now))
            .min();
        if let Some(next) = next {
            self.due = Some(next);
            world.arm(next, machine::Due::Terminals(Due::Frames));
        }
    }
}
