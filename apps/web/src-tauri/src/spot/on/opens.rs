//! How the window opens: over the app in front, as the person asks for it or by itself.

use serde::{Deserialize, Serialize};
use tauri::Manager as _;

use super::super::now::Told;
use super::super::{Spot, tell};
use super::{Leaves, On};

/// By what it opens.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Opens {
    /// The person called it by its shortcut, or from Localix Code.
    Called,
    /// They pressed the shelf.
    Pressed,
    /// Their pointer rests on the shelf: it opens to be looked at, and has no keys until they press it.
    Pointed,
    /// It goes along with what they speak to. It has no keys.
    Along,
}

impl Opens {
    /// Whatever stands open, it opens anew and with the keys.
    const fn takes(self) -> bool {
        matches!(self, Self::Called | Self::Pressed)
    }

    /// It is opened from the shelf, and stays at the screen of that.
    const fn stays(self) -> bool {
        matches!(self, Self::Pressed | Self::Pointed)
    }
}

/// How it is open, for the page.
#[derive(Clone, Serialize)]
struct Opened {
    opening: u64,
    by: Opens,
    now: Told,
}

impl On {
    /// Opens over the app in front; over Localix Code itself it never does.
    pub(in crate::spot) fn open(&mut self, by: Opens) {
        let may = !self.code && (by.takes() || !self.turns.is_open());
        let front = may.then(self.system.front).flatten();
        let Some(place) = front else {
            // A call may have been on its way into it.
            return tell(&self.app, "spot://unopened", ());
        };
        if by.takes() {
            self.leave(self.turns.front(), Leaves::Stays);
            self.takes = true;
        }
        let opening = self.turns.opens();
        if !by.stays() || self.area.is_none() {
            self.stands_at(place);
        }
        let now = self.app.state::<Spot>().open_now().told(&self.folder);
        tell(&self.app, "spot://opened", Opened { opening, by, now });
    }
}
