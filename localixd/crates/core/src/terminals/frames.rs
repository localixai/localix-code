//! When a terminal's viewers are sent its screen. A program's output changes the screen; the
//! frames go at one due moment [`FRAME_MS`] later, so a burst of output is one frame per viewer
//! and not one per read. A program that holds its frame back (synchronized output) is drawn when
//! it lets go, or when the engine's hold runs out (`Engine::hold_due`). One due moment for the
//! whole family, armed by an event and taken when it comes (E5): nothing is drawn while nothing
//! changes.

use std::time::Duration;

use localixd_contracts::time::Now;
use localixd_vt::{Engine, View};

use super::screen::Changed;
use super::terminal::Terminal;
use super::{Due, Terminals};
use crate::machine;
use crate::{ConnId, World};

/// How long after a change its frame is sent: a frame at most every 16 ms, 60 a second.
pub const FRAME_MS: u64 = 16;

/// `_ai.localix/terminals/frame`.
const FRAME: &str = "_ai.localix/terminals/frame";

impl Terminal {
    /// Draws what changed on its screen, unless its program holds the frame back, and sends each
    /// viewer that may reach it the rows that changed, or the whole screen when it is to have
    /// it. A viewer that may not reach it now is sent nothing, and the whole screen once it may.
    pub(super) fn send_frames(&mut self, world: &mut World) {
        let mut changed = Changed::default();
        if !Engine::synchronized(&self.screen) {
            self.changed = false;
            if self.view.frame(&self.screen, &mut self.frame, false) {
                changed = self.drawn.update(&self.frame);
            }
        }
        let viewers: Vec<(ConnId, bool)> = (self.viewers.keys().copied())
            .map(|conn| (conn, self.reachable(world, conn)))
            .collect();
        for (conn, reachable) in viewers {
            let Some(viewer) = self.viewers.get_mut(&conn) else {
                continue;
            };
            if !reachable {
                viewer.full = true;
                continue;
            }
            let only = match (viewer.full || changed.size, changed.any()) {
                (true, _) => None,
                (false, true) => Some(&changed.rows),
                (false, false) => continue,
            };
            let Some(message) = self.drawn.message(&self.id, only, &mut viewer.told) else {
                continue;
            };
            viewer.full = false;
            if let Ok(params) = world.serialized(&message) {
                world.notify(conn, FRAME, params);
            }
        }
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
