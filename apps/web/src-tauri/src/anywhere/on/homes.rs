//! How the window goes with Localix Code, whose chat it shows: out of sight while that is in front, out of the chat as it opens
//! over an app, and home to the chat as the person is back.

use std::time::Instant;

use super::super::chat::From;
use super::super::place::Rect;
use super::super::sight::{Came, Late, WAITS};
use super::super::{later, tell};
use super::{Leaves, On, does};

impl On {
    /// Localix Code has come in front. An open window waits for its page to say where the chat stands; any other goes at once.
    pub(in crate::anywhere) fn came(&mut self) {
        let Some(came) = self.sight.came(self.seen) else {
            return;
        };
        match came {
            Came::Lands => {}
            Came::Waits(time) => self.minds(time),
            Came::Hides => {
                if self.turns.is_open() {
                    // It is just being opened.
                    self.folds();
                }
                self.turns.leaves();
                self.hide();
            }
        }
        // Its page knows whether the person had another chat here.
        tell(&self.app, "anywhere://home", ());
    }

    /// Another app has come in front: the folded window is seen again.
    pub(in crate::anywhere) fn other(&mut self) {
        self.sight.other();
        self.rests();
    }

    /// The next showing begins at `at`, where the chat stands; none, it does not stand anywhere.
    pub(in crate::anywhere) fn from(&mut self, at: Option<Rect>) {
        self.from = at.map(|at| From::of(at, Instant::now()));
    }

    /// Where the window comes out of as it is shown now.
    pub(super) fn begins(&mut self) -> Option<Rect> {
        self.from.take()?.taken(Instant::now())
    }

    /// It goes home to `at`, or fades where it is. Nothing where it is not open and seen.
    pub(in crate::anywhere) fn lands(&mut self, at: Option<Rect>) {
        if !self.seen {
            return;
        }
        let Some(time) = self.sight.lands() else {
            return;
        };
        let over = self.system.over;
        does(&self.app, move || over.lands(at));
        // The system says when it is there; should it not, the window would stand there unseen, and take the clicks.
        self.minds(time);
    }

    /// It is home: out of sight, and its page is told.
    pub(in crate::anywhere) fn landed(&mut self) {
        if self.sight.landed() {
            self.leave(self.turns.front(), Leaves::Goes);
            tell(&self.app, "anywhere://closed", ());
        }
    }

    fn minds(&self, time: u64) {
        later(&self.app, Some(WAITS), move |on| {
            match on.sight.late(time) {
                Late::Nothing => {}
                Late::Lands => on.lands(None),
                Late::Landed => on.landed(),
            }
        });
    }
}
