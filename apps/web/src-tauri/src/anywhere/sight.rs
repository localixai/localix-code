//! Whether the window over other apps may be seen, by who is in front. While Localix Code is, it is not: the chat stands there
//! itself. A folded window goes at once and is back with the next app; an open one waits a moment for Localix Code's page to
//! say where the chat stands, and goes home to it. Pure.

use std::time::Duration;

/// So long an open window waits to be told where its chat stands, and so long its way home may take at most: after that it is
/// put away without it.
pub(super) const WAITS: Duration = Duration::from_secs(1);
/// On its way home, or about to be.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Home {
    #[default]
    Away,
    /// Localix Code has come in front, and nobody has said yet where the chat stands. Which time this is.
    Waits(u64),
    Lands(u64),
}

/// What Localix Code coming in front means for the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Came {
    /// It goes out of sight at once.
    Hides,
    /// It is open, and waits for its place in the chat until [`WAITS`] have gone by.
    Waits(u64),
    /// It is on its way there already.
    Lands,
}

/// What is to be done once a wait is over.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Late {
    Nothing,
    /// Nobody said where the chat stands: it goes where it is.
    Lands,
    /// It was never told that the way was over.
    Landed,
}

#[derive(Debug, Default)]
pub(super) struct Sight {
    /// Localix Code is the app in front.
    code: bool,
    home: Home,
    /// The number of the last wait or way home, by which its time is told from an earlier one's.
    times: u64,
}

impl Sight {
    /// `code`: Localix Code is in front now.
    pub(super) fn of(code: bool) -> Self {
        Self {
            code,
            ..Self::default()
        }
    }

    pub(super) const fn is_code(&self) -> bool {
        self.code
    }

    /// Localix Code has come in front; `open`: the window is open and seen. None, it was there already.
    pub(super) fn came(&mut self, open: bool) -> Option<Came> {
        if std::mem::replace(&mut self.code, true) {
            return None;
        }
        if matches!(self.home, Home::Lands(_)) {
            return Some(Came::Lands);
        }
        if !open {
            return Some(Came::Hides);
        }
        self.times += 1;
        self.home = Home::Waits(self.times);
        Some(Came::Waits(self.times))
    }

    /// Another app has come in front.
    pub(super) fn other(&mut self) {
        self.code = false;
        if matches!(self.home, Home::Waits(_)) {
            // The person was only passing by: it stays where it is.
            self.home = Home::Away;
        }
    }

    /// Whether the window may open now with nobody asking.
    pub(super) const fn unasked(&self) -> bool {
        !self.code
    }

    /// The person asks for the window: whatever it was at is over. False, there is no other app for it to be over.
    pub(super) fn asked(&mut self) -> bool {
        if !self.code {
            self.home = Home::Away;
        }
        !self.code
    }

    /// Whether the open window is shown as its page draws it; `seen`: it is in sight already.
    pub(super) const fn shows(&self, seen: bool) -> bool {
        !self.is_landing() && (seen || !self.code)
    }

    /// Whether the folded window is kept out of sight.
    pub(super) const fn holds(&self) -> bool {
        self.code || self.is_landing()
    }

    pub(super) const fn is_landing(&self) -> bool {
        matches!(self.home, Home::Lands(_))
    }

    /// It goes home now: which time this is. None, it is on its way.
    pub(super) fn lands(&mut self) -> Option<u64> {
        if self.is_landing() {
            return None;
        }
        self.times += 1;
        self.home = Home::Lands(self.times);
        Some(self.times)
    }

    /// It is there; false, it was called elsewhere on its way.
    pub(super) fn landed(&mut self) -> bool {
        let is = self.is_landing();
        if is {
            self.home = Home::Away;
        }
        is
    }

    /// [`WAITS`] have gone by since that time.
    pub(super) fn late(&self, time: u64) -> Late {
        match self.home {
            Home::Waits(this) if this == time => Late::Lands,
            Home::Lands(this) if this == time => Late::Landed,
            _ => Late::Nothing,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Came, Late, Sight};

    /// Localix Code comes in front of an open window: which wait begins; 0, none does.
    fn waits(sight: &mut Sight) -> u64 {
        match sight.came(true) {
            Some(Came::Waits(time)) => time,
            _ => 0,
        }
    }

    #[test]
    fn a_folded_window_is_out_of_sight_while_localix_code_is_in_front() {
        let mut sight = Sight::of(false);
        assert!(!sight.holds());
        assert_eq!(sight.came(false), Some(Came::Hides));
        assert_eq!(sight.came(false), None, "it was there already");
        assert!(sight.holds() && !sight.shows(false));
        sight.other();
        assert!(!sight.holds() && sight.shows(false));
    }

    #[test]
    fn an_open_one_waits_for_its_place_and_goes_without_it_after_a_while() {
        let mut sight = Sight::of(false);
        let time = waits(&mut sight);
        assert!(time > 0 && sight.shows(true), "its page may still draw it");
        assert_eq!(sight.late(time), Late::Lands);
        let way = sight.lands().unwrap_or_default();
        assert_eq!(sight.late(time), Late::Nothing, "it was told in time");
        assert!(!sight.shows(true) && sight.holds(), "nothing moves it now");
        assert_eq!(sight.lands(), None, "once");
        assert_eq!(sight.late(way), Late::Landed);
        assert!(sight.landed() && !sight.landed());
        assert_eq!(sight.late(way), Late::Nothing);
    }

    #[test]
    fn who_only_passes_by_localix_code_finds_it_where_it_was() {
        let mut sight = Sight::of(false);
        let time = waits(&mut sight);
        sight.other();
        assert_eq!(sight.late(time), Late::Nothing);
        assert!(sight.shows(true));
    }

    #[test]
    fn it_may_be_on_its_way_home_before_localix_code_is_there() {
        let mut sight = Sight::of(false);
        assert!(sight.lands().is_some());
        assert_eq!(sight.came(true), Some(Came::Lands));
        assert!(sight.is_landing());
        // Called over another app on its way, it goes there.
        sight.other();
        assert!(sight.asked() && !sight.landed());
    }

    #[test]
    fn nothing_opens_over_localix_code() {
        let mut sight = Sight::of(true);
        assert!(!sight.asked() && !sight.unasked());
        sight.other();
        assert!(sight.asked() && sight.unasked());
    }
}
