//! How the window opens: over the app in front, as the person asks for it or by itself.

use serde::Serialize;
use tauri::Manager as _;

use super::super::now::Told;
use super::super::{Anywhere, Theirs, tell};
use super::{Leaves, On};

/// What it is open over, for the page.
#[derive(Clone, Serialize)]
struct Opened {
    opening: u64,
    /// The chat it is opened with; none, whichever goes on.
    from: Option<String>,
    /// The person asked for it.
    asked: bool,
    app: Theirs,
    now: Told,
}

impl On {
    /// Opens over the app in front, with the chat `from`. Not `asked`, it leaves an open window as it is. Over Localix Code itself
    /// it never does.
    pub(in crate::anywhere) fn open(&mut self, from: Option<String>, asked: bool) {
        let may = if asked {
            self.sight.asked()
        } else {
            self.sight.unasked() && !self.turns.is_open()
        };
        let front = may.then(self.system.front).flatten();
        let Some((app, place)) = front else {
            // A call may have been on its way into it.
            return tell(&self.app, "anywhere://unopened", ());
        };
        if asked {
            self.leave(self.turns.front(), Leaves::Stays);
        }
        if !self.turns.is_open() && self.rests.is_some() {
            // The shelf gives way while the page draws the chat that comes out of it.
            self.fades();
        }
        let opening = self.turns.opens();
        self.stands_at(place, asked);
        let now = self.app.state::<Anywhere>().open_now().told(&self.folder);
        let opened = Opened {
            opening,
            from,
            asked,
            app,
            now,
        };
        tell(&self.app, "anywhere://opened", opened);
    }
}
