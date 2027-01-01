//! Where the window stands and whether it has the keys: open, beside its shelf.

use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::json;

use super::super::edge::Screen;
use super::super::place::{Rect, Size, area_of};
use super::super::{Manner, tell};
use super::{On, does};

/// So long as it opens its page finds its size, and it stays level with its shelf; then its foot is where it is.
const OPENS: Duration = Duration::from_millis(700);

/// What becomes of the window that is left.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Leaves {
    /// It fades, and its page draws it folded in a moment.
    Folds,
    /// It stays in sight as it is, on its way over another app.
    Stays,
    /// Out of sight.
    Goes,
}

impl On {
    /// On the screen of the app in front, or of the pointer where that has no window. `takes`: it is to have the keys as it is
    /// shown.
    pub(super) fn stands_at(&mut self, place: Option<Rect>, takes: bool) {
        let monitors = self.app.available_monitors().unwrap_or_default();
        let pointer = || {
            let at = self.app.cursor_position().ok()?;
            // Where screens differ in scale the pointer is told in that of the first.
            let scale = monitors.first().map_or(1.0, tauri::Monitor::scale_factor);
            Some(Rect {
                x: at.x / scale,
                y: at.y / scale,
                ..Rect::default()
            })
        };
        let place = place.or_else(pointer).unwrap_or_default();
        self.area = area_of(place, &self.rooms());
        self.takes = takes;
    }

    fn rooms(&self) -> Vec<Rect> {
        self.screens().iter().map(|screen| screen.room).collect()
    }

    pub(super) fn screens(&self) -> Vec<Screen> {
        let monitors = self.app.available_monitors().unwrap_or_default();
        monitors.iter().map(screen).collect()
    }

    /// The screen it stood on last, or the first where that is there no more.
    pub(super) fn screen(&self) -> Option<Screen> {
        let screens = self.screens();
        let last = screens.iter().find(|screen| Some(screen.room) == self.area);
        last.or(screens.first()).copied()
    }

    /// Shows the window as large as its page drew it; not `keys`, those it has go back to the app. Nothing, where it was left
    /// meanwhile.
    pub(in crate::spot) fn show(&mut self, size: Size, keys: bool) {
        (self.size, self.rests) = (size, None);
        if !self.turns.is_open() || !self.sight.shows(self.seen) {
            return;
        }
        let from = if self.seen { None } else { self.begins() };
        if !self.seen {
            self.since = Instant::now();
        }
        self.seen = true;
        let manner = if keys && !self.sight.is_code() && std::mem::take(&mut self.takes) {
            self.keys.store(true, Ordering::Relaxed);
            Manner::Takes
        } else if !keys && self.keys.swap(false, Ordering::Relaxed) {
            Manner::Gives
        } else {
            Manner::Stays
        };
        self.put(size, manner, from);
    }

    /// The person dragged the open window to `at`: it is there until it folds, and then at its shelf again.
    pub(in crate::spot) fn moved(&mut self, at: Rect) {
        let areas = self.rooms();
        self.area = area_of(at, &areas).or(self.area);
        self.dragged = Some((at.x + at.width, at.bottom()));
        if self.seen {
            self.show(self.size, self.keys.load(Ordering::Relaxed));
        }
    }

    /// On the screen it stood on last, or on the first where that is there no more.
    fn put(&mut self, size: Size, manner: Manner, from: Option<Rect>) {
        let Some(screen) = self.screen() else {
            return;
        };
        let at = if let Some(corner) = self.dragged {
            screen.dragged(corner, size)
        } else {
            let foot = self.foot.filter(|_| self.since.elapsed() > OPENS);
            let at = screen.beside(self.shelf, self.along, size, foot);
            self.foot = Some(at.bottom());
            at
        };
        let over = self.system.over;
        does(&self.app, move || over.show(at, manner, from));
    }

    /// The window is left as it was opened by that `opening`; nothing, where it has opened anew by now. Over Localix Code nothing of it
    /// stays. On its way home it goes on.
    pub(in crate::spot) fn leave(&mut self, opening: Option<u64>, how: Leaves) {
        if self.turns.is_open() && self.turns.front() != opening {
            return;
        }
        self.turns.leaves();
        let was_seen = std::mem::take(&mut self.seen);
        (self.foot, self.dragged) = (None, None);
        self.keys.store(false, Ordering::Relaxed);
        if how == Leaves::Goes {
            self.rests = None;
        }
        if self.sight.is_landing() {
            return;
        }
        if how == Leaves::Goes || self.sight.is_code() {
            self.hide();
        } else if how == Leaves::Folds && was_seen {
            self.fades();
        }
    }

    /// It gives way where it is to what its page draws next.
    pub(super) fn fades(&self) {
        let over = self.system.over;
        does(&self.app, move || over.fades());
    }

    pub(super) fn hide(&self) {
        let over = self.system.over;
        does(&self.app, move || over.hide());
    }

    /// The person clicked in the app under the window: its page is told.
    pub(in crate::spot) fn touched(&self) {
        let there = !self.keys.load(Ordering::Relaxed);
        if let Some(opening) = self.turns.front().filter(|_| there) {
            tell(&self.app, "spot://touched", json!({ "opening": opening }));
        }
    }
}

/// A screen as it is placed by: in points, whole and without its menu bar and Dock.
fn screen(monitor: &tauri::Monitor) -> Screen {
    let (scale, room) = (monitor.scale_factor(), monitor.work_area());
    let rect = |at: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>| {
        let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
        Rect {
            x: at.x,
            y: at.y,
            width: size.width,
            height: size.height,
        }
    };
    Screen {
        whole: rect(*monitor.position(), *monitor.size()),
        room: rect(room.position, room.size),
    }
}
