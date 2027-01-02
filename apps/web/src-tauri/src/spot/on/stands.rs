//! Where the window stands and whether it has the keys; how its shelf is dragged along the edge, or to another one; and how it goes as it is
//! left and as Localix Code comes in front.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;

use super::super::edge::{Along, Edge, Point, Screen, Shelf};
use super::super::place::{Rect, area_of};
use super::super::{Manner, later, tell};
use super::{On, does, keep};

/// By then it has faded (`plugins/macos/src/card/clear.rs`).
const GOES: Duration = Duration::from_millis(220);

/// What its page draws.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub(crate) struct Drawn {
    edge: Edge,
    /// So deep a strip it asks for, inward from the edge.
    deep: f64,
    /// So much of the shelf, along the edge, is to stay on the screen.
    span: f64,
    /// The chat is open beside the shelf.
    open: bool,
    /// It is to have the keys.
    keys: bool,
    /// Nothing there goes on or waits: over a full screen it is not wanted.
    quiet: bool,
}

impl Drawn {
    const fn shelf(self) -> Shelf {
        Shelf {
            edge: self.edge,
            span: self.span,
        }
    }

    /// How the window stands with that, which does not take the keys now.
    const fn manner(self, had_keys: bool) -> Manner {
        match self {
            Self { keys: true, .. } => Manner::Stays,
            _ if had_keys => Manner::Gives,
            Self { open: true, .. } => Manner::Stays,
            Self { quiet: true, .. } => Manner::Quiet,
            Self { .. } => Manner::Folded,
        }
    }
}

/// What becomes of the window that is left.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Leaves {
    /// Its page takes the chat back into the shelf.
    Folds,
    /// It stays as it is, on its way over another app.
    Stays,
    /// Out of sight.
    Goes,
}

impl On {
    /// On the screen of the app in front, or of the pointer where that has no window.
    pub(super) fn stands_at(&mut self, place: Option<Rect>) {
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
        let rooms: Vec<Rect> = self.screens().iter().map(|screen| screen.room).collect();
        self.area = area_of(place, &rooms);
    }

    fn screens(&self) -> Vec<Screen> {
        let monitors = self.app.available_monitors().unwrap_or_default();
        let notch = self.system.notch;
        (monitors.iter().map(screen))
            .map(|one| Screen {
                notch: notch(one.whole),
                ..one
            })
            .collect()
    }

    /// The screen it stood on last, or the first where that is there no more.
    fn screen(&self) -> Option<Screen> {
        let screens = self.screens();
        let last = screens.iter().find(|screen| Some(screen.room) == self.area);
        last.or(screens.first()).copied()
    }

    /// Its page draws that now.
    pub(in crate::spot) fn stands(&mut self, drawn: Drawn) {
        // Given to another app by a press there, the keys are not taken back by what comes here.
        self.takes |= drawn.keys && !self.drawn.is_some_and(|last| last.keys);
        self.drawn = Some(drawn);
        self.puts();
    }

    /// The window is where its page's shelf is, where it may be seen. What was drawn for how it stood before is no matter.
    fn puts(&mut self) {
        let is_now = |drawn: &Drawn| drawn.open == self.turns.is_open() && !self.code;
        let (Some(drawn), Some(screen)) = (self.drawn.filter(is_now), self.screen()) else {
            return;
        };
        let place = screen.place(drawn.shelf(), self.along, drawn.deep);
        if self.told.replace(place) != Some(place) {
            tell(&self.app, "spot://place", place);
        }
        self.seen = drawn.open;
        let takes = std::mem::take(&mut self.takes) && drawn.keys;
        let manner = if takes {
            self.keys.store(true, Ordering::Relaxed);
            Manner::Takes
        } else {
            drawn.manner(!drawn.keys && self.keys.swap(false, Ordering::Relaxed))
        };
        let strip = screen.strip(drawn.edge, drawn.deep);
        if takes || self.shown != Some((strip, manner)) {
            self.shown = Some((strip, manner));
            let over = self.system.over;
            does(&self.app, move || over.show(strip, manner));
        }
    }

    /// The person took the shelf at `from` and has it at `to` by now: it goes along its edge with the pointer, or to the edge, and the
    /// screen, that the pointer is at.
    pub(in crate::spot) fn slides(&mut self, from: Point, to: Point) {
        // With none its page draws it for another edge just now.
        let (Some(drawn), Some(screen)) = (self.drawn, self.screen()) else {
            return;
        };
        let along = self.along;
        let taken = *(self.taken).get_or_insert_with(|| screen.taken(drawn.shelf(), along, from));
        let (x, y) = to;
        let screens = self.screens();
        let on = (screens.iter().find(|one| one.whole.holds(x, y))).map_or(screen, |one| *one);
        self.area = Some(on.room);
        let edge = on.nearest(drawn.edge, to);
        if edge == drawn.edge {
            self.along = on.along(edge, to, taken);
            self.puts();
        } else {
            self.turns_to(edge, on.along(edge, to, 0.0));
        }
    }

    /// Its page draws it for that edge first, which is the person's own setting, and it is seen there then.
    fn turns_to(&mut self, edge: Edge, along: Along) {
        (self.along, self.taken, self.drawn, self.shown) = (along, Some(0.0), None, None);
        let over = self.system.over;
        does(&self.app, move || over.fades());
        tell(&self.app, "spot://edge", json!({ "edge": edge }));
    }

    /// It was let go, and stays there.
    pub(in crate::spot) fn slid(&mut self) {
        if self.taken.take().is_some() {
            keep(&self.along_kept, &self.along);
        }
    }

    /// The window is left as it was opened by that `opening`; nothing, where it has opened anew by now.
    pub(in crate::spot) fn leave(&mut self, opening: Option<u64>, how: Leaves) {
        if self.turns.is_open() && self.turns.front() != opening {
            return;
        }
        self.turns.leaves();
        self.seen = false;
        if how == Leaves::Goes {
            self.drawn = None;
            self.goes();
        }
    }

    fn goes(&mut self) {
        self.shown = None;
        self.keys.store(false, Ordering::Relaxed);
        let over = self.system.over;
        does(&self.app, move || over.goes());
    }

    /// Localix Code has come in front, and has the chat itself. The window goes as it is, and folds once nobody sees it; who only passes by
    /// finds it where it was.
    pub(in crate::spot) fn came(&mut self) {
        if std::mem::replace(&mut self.code, true) {
            return;
        }
        // Its page knows whether the person had another chat here.
        tell(&self.app, "spot://home", ());
        self.goes();
        later(&self.app, Some(GOES), |on| {
            if on.code && on.turns.is_open() {
                on.leave(on.turns.front(), Leaves::Folds);
                tell(&on.app, "spot://closed", ());
            }
        });
    }

    /// Another app has come in front: the window is seen again.
    pub(in crate::spot) fn other(&mut self) {
        self.code = false;
        self.puts();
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
        notch: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DRAWN: Drawn = Drawn {
        edge: Edge::Right,
        deep: 600.0,
        span: 300.0,
        open: false,
        keys: false,
        quiet: false,
    };

    #[test]
    fn it_has_no_keys_but_where_its_page_asks_and_gives_back_those_it_had() {
        let quiet = Drawn {
            quiet: true,
            ..DRAWN
        };
        let open = Drawn {
            open: true,
            ..DRAWN
        };
        assert_eq!(DRAWN.manner(false), Manner::Folded);
        assert_eq!(quiet.manner(false), Manner::Quiet);
        assert_eq!(open.manner(false), Manner::Stays);
        assert_eq!(open.manner(true), Manner::Gives);
        // An answer is written in a card of the shelf.
        let written = Drawn {
            keys: true,
            ..DRAWN
        };
        assert_eq!(written.manner(false), Manner::Stays);
    }
}
