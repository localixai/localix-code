//! How the window opens: over the app in front, as the person asks for it or by itself.

use serde::Serialize;
use tauri::Manager as _;

use super::super::now::Told;
use super::super::{Spot, tell};
use super::{Leaves, On, does};

/// How it is open, for the page.
#[derive(Clone, Serialize)]
struct Opened {
    opening: u64,
    /// The person asked for it.
    asked: bool,
    now: Told,
}

impl On {
    /// Opens over the app in front. Not `asked`, it leaves an open window as it is. Over Localix Code itself
    /// it never does.
    pub(in crate::spot) fn open(&mut self, asked: bool) {
        let may = if asked {
            self.sight.asked()
        } else {
            self.sight.unasked() && !self.turns.is_open()
        };
        let front = may.then(self.system.front).flatten();
        let Some(place) = front else {
            // A call may have been on its way into it.
            return tell(&self.app, "spot://unopened", ());
        };
        if asked {
            self.leave(self.turns.front(), Leaves::Stays);
        }
        if !self.turns.is_open() && self.rests.is_some() {
            // What was pressed on the shelf is the window's from now on, while the page draws the chat in it.
            let over = self.system.over;
            does(&self.app, move || over.opens());
        }
        let opening = self.turns.opens();
        self.stands_at(place, asked);
        let now = self.app.state::<Spot>().open_now().told(&self.folder);
        let opened = Opened {
            opening,
            asked,
            now,
        };
        tell(&self.app, "spot://opened", opened);
    }
}
