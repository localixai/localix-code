//! Where the window stands and whether it has the keys: open or folded, in the corner the person has it in.

use std::sync::atomic::Ordering;

use serde_json::json;

use super::super::place::{Rect, Size, area_of, corner, corner_of};
use super::super::{Manner, tell};
use super::{On, does};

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
        let monitors = self.app.available_monitors().unwrap_or_default();
        monitors.iter().map(room).collect()
    }

    /// Shows the window as large as its page drew it; not `keys`, those it has go back to the app. Nothing, where it was left
    /// meanwhile.
    pub(in crate::anywhere) fn show(&mut self, size: Size, keys: bool) {
        (self.size, self.rests) = (size, false);
        if !self.turns.is_open() || !self.sight.shows(self.seen) {
            return;
        }
        let from = if self.seen { None } else { self.begins() };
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

    /// Shows the window folded, in the same corner, unless it is open, or has it so once it may be seen. `quiet`: nothing in it
    /// goes on or waits.
    pub(in crate::anywhere) fn corner(&mut self, size: Size, quiet: bool) {
        if !self.turns.is_open() {
            self.folded = if quiet { Manner::Quiet } else { Manner::Corner };
            (self.size, self.rests) = (size, true);
            self.rests();
        }
    }

    /// The folded window is where it stands folded, where it may be seen.
    pub(super) fn rests(&self) {
        if self.rests && !self.turns.is_open() && !self.sight.holds() {
            self.put(self.size, self.folded, None);
        }
    }

    /// The person dragged the window to `at`: it stands and opens there from now on, folded or not.
    pub(in crate::anywhere) fn moved(&mut self, at: Rect) {
        let areas = self.rooms();
        let Some(area) = area_of(at, &areas) else {
            return;
        };
        (self.area, self.corner) = (Some(area), corner_of(area, at));
        if let Err(why) = self.keep() {
            eprintln!("Localix Wing: its place was not kept: {why}");
        }
        if self.seen {
            self.show(self.size, self.keys.load(Ordering::Relaxed));
        } else {
            self.rests();
        }
    }

    fn keep(&self) -> std::io::Result<()> {
        if let Some(folder) = self.kept.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(&self.kept, serde_json::to_vec(&self.corner)?)
    }

    /// On the screen it stood on last, or on the first where that is there no more.
    fn put(&self, size: Size, manner: Manner, from: Option<Rect>) {
        let areas = self.rooms();
        let Some(area) = (self.area.filter(|area| areas.contains(area))).or(areas.first().copied())
        else {
            return;
        };
        let (over, at) = (self.system.over, corner(area, self.corner, size));
        does(&self.app, move || over.show(at, manner, from));
    }

    /// The window is left as it was opened by that `opening`; nothing, where it has opened anew by now. `stays`: it is in sight until its page
    /// has drawn what comes in its place, but not over Localix Code. On its way home it goes on.
    pub(in crate::anywhere) fn leave(&mut self, opening: Option<u64>, stays: bool) {
        if self.turns.is_open() && self.turns.front() != opening {
            return;
        }
        self.turns.leaves();
        self.seen = false;
        self.keys.store(false, Ordering::Relaxed);
        if !stays {
            self.rests = false;
        }
        if !self.sight.is_landing() && (!stays || self.sight.is_code()) {
            self.hide();
        }
    }

    pub(super) fn hide(&self) {
        let over = self.system.over;
        does(&self.app, move || over.hide());
    }

    /// The person clicked in the app under the window: its page is told.
    pub(in crate::anywhere) fn touched(&self) {
        let there = !self.keys.load(Ordering::Relaxed);
        if let Some(opening) = self.turns.front().filter(|_| there) {
            tell(
                &self.app,
                "anywhere://touched",
                json!({ "opening": opening }),
            );
        }
    }
}

/// The room of a screen, without its menu bar and Dock.
fn room(monitor: &tauri::Monitor) -> Rect {
    let (scale, room) = (monitor.scale_factor(), monitor.work_area());
    let at = room.position.to_logical::<f64>(scale);
    let size = room.size.to_logical::<f64>(scale);
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}
