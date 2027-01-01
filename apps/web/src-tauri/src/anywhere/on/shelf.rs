//! The window folded: a shelf at an edge of the screen, which the person drags along it, or to another one.

use serde_json::json;

use super::super::edge::{Along, Edge, Folded, Point};
use super::super::place::{Rect, Size};
use super::super::{Manner, tell};
use super::{On, Rests, does, keep};

impl On {
    /// Shows the window folded, unless it is open, or has it so once it may be seen. `quiet`: nothing on it goes on or waits.
    pub(in crate::anywhere) fn folded(&mut self, size: Size, at: Folded, quiet: bool) {
        if !self.turns.is_open() {
            self.rests = Some(Rests { size, at, quiet });
            self.rests();
        }
    }

    /// The shelf is at its edge, where it may be seen.
    pub(super) fn rests(&self) {
        let Some(Rests { size, at, quiet }) = self.rests.filter(|_| self.is_shelf()) else {
            return;
        };
        let Some(screen) = self.screen() else {
            return;
        };
        let (over, place) = (self.system.over, screen.shelf(at, self.along, size));
        let manner = if quiet { Manner::Quiet } else { Manner::Folded };
        does(&self.app, move || over.show(place, manner, None));
    }

    fn is_shelf(&self) -> bool {
        !self.turns.is_open() && !self.sight.holds()
    }

    /// What of the shelf the open window comes out of; none, there is no shelf to be seen.
    pub(super) fn mouth(&self) -> Option<Rect> {
        let Rests { at, .. } = self.rests.filter(|_| !self.sight.holds())?;
        Some(self.screen()?.mouth(at, self.along))
    }

    /// The person took the shelf at `from` and has it at `to` by now: it goes along its edge with the pointer, or to the edge, and the
    /// screen, that the pointer is at.
    pub(in crate::anywhere) fn slides(&mut self, from: Point, to: Point) {
        let Some(screen) = self.screen() else {
            return;
        };
        let Some(Rests { at, .. }) = self.rests else {
            // Its page draws it for another edge just now.
            return;
        };
        let taken = *(self.taken).get_or_insert_with(|| screen.taken(at, self.along, from));
        let (x, y) = to;
        let screens = self.screens();
        let on = (screens.iter().find(|one| one.whole.holds(x, y))).map_or(screen, |one| *one);
        self.area = Some(on.room);
        let edge = on.nearest(at.edge, to);
        if edge == at.edge {
            self.along = on.along(edge, to, taken);
            self.rests();
        } else {
            self.turns_to(edge, on.along(edge, to, 0.0));
        }
    }

    /// Its page draws it for that edge first, which is the person's own setting, and it is seen there then.
    fn turns_to(&mut self, edge: Edge, along: Along) {
        (self.along, self.taken, self.rests) = (along, Some(0.0), None);
        self.fades();
        tell(&self.app, "anywhere://edge", json!({ "edge": edge }));
    }

    /// It was let go, and stays there.
    pub(in crate::anywhere) fn slid(&mut self) {
        if self.taken.take().is_some() {
            keep(&self.along_kept, &self.along);
        }
    }
}
