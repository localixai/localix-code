//! Where the window stands and whether it has the keys: open or folded, in the corner the person has it in, and out of the way for
//! a moment while something is done in the app under it.

use std::sync::atomic::Ordering;

use serde_json::json;

use super::super::place::{Rect, Size, area_of, corner, corner_of};
use super::super::{Manner, tell};
use super::{On, does};

impl On {
    /// On the screen of what the person is at, or of the pointer where nobody says where that is. `takes`: it is to have the
    /// keys as it is shown.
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
        self.is_at(place.or_else(pointer).unwrap_or_default());
        (self.stands, self.takes) = (true, takes);
    }

    /// Its screen is the one with `place` from now on.
    pub(super) fn is_at(&mut self, place: Rect) {
        self.area = area_of(place, &self.rooms());
    }

    fn rooms(&self) -> Vec<Rect> {
        let monitors = self.app.available_monitors().unwrap_or_default();
        monitors.iter().map(room).collect()
    }

    /// Shows the window as large as its page drew it; not `keys`, those it has go back to the app. Nothing, where it was left
    /// meanwhile.
    pub(in crate::anywhere) fn show(&mut self, size: Size, keys: bool) {
        (self.size, self.rests) = (size, false);
        if !self.stands || !self.sight.shows(self.seen) {
            return;
        }
        let from = if self.seen { None } else { self.begins() };
        self.seen = true;
        let manner = if self.aside {
            Manner::Aside
        } else if keys && !self.sight.is_code() && std::mem::take(&mut self.takes) {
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
        if self.turns.front().is_none() {
            self.folded = if quiet { Manner::Quiet } else { Manner::Corner };
            (self.size, self.rests) = (size, true);
            self.rests();
        }
    }

    /// The folded window is where it stands folded, where it may be seen.
    pub(super) fn rests(&self) {
        if self.rests && self.turns.front().is_none() && !self.sight.holds() {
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

    /// The app has its keys again and the window stays in sight: something is typed or pressed there. Which time this
    /// is, for [`Self::returns`].
    pub(in crate::anywhere) fn aside(&mut self) -> u64 {
        self.asides += 1;
        if !self.stands || self.aside {
            return self.asides;
        }
        // Where the person had gone into the app themselves, the keys stay there after.
        self.takes = self.keys.swap(false, Ordering::Relaxed);
        self.aside = true;
        self.put(self.size, Manner::Aside, None);
        self.asides
    }

    /// The window has the keys again after that [`Self::aside`], if it is still open and nothing else is done by now.
    pub(in crate::anywhere) fn returns(&mut self, time: u64) {
        if self.asides == time && std::mem::take(&mut self.aside) {
            self.show(self.size, true);
        }
    }

    /// The window is out of sight and the place is still known: the text is put in.
    pub(in crate::anywhere) fn yields(&mut self) {
        self.shut();
        self.hide();
    }

    /// The window over `desk` is left; nothing, where it is open over another by now. `stays`: it is in sight until its page
    /// has drawn what comes in its place, but not over Localix Code. On its way home it goes on.
    pub(in crate::anywhere) fn leave(&mut self, desk: Option<u64>, stays: bool) {
        if self.turns.front().is_some() && self.turns.front() != desk {
            return;
        }
        self.turns.leaves();
        self.stands = false;
        self.shut();
        if !stays {
            self.rests = false;
        }
        if !self.sight.is_landing() && (!stays || self.sight.is_code()) {
            self.hide();
        }
    }

    fn shut(&mut self) {
        (self.seen, self.aside) = (false, false);
        self.keys.store(false, Ordering::Relaxed);
    }

    pub(super) fn hide(&self) {
        let over = self.system.over;
        does(&self.app, move || over.hide());
    }

    /// The person did something in the app under the window: its page is told, which asks again what they have chosen.
    pub(in crate::anywhere) fn touched(&self) {
        let there = self.stands && !self.aside && !self.keys.load(Ordering::Relaxed);
        if let Some(desk) = self.turns.front().filter(|_| there) {
            tell(&self.app, "anywhere://touched", json!({ "desk": desk }));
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
