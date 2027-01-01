//! What a press of the shortcut comes to: let go at once it opens the window or folds it, held it has the microphone
//! listen for as long. A window that is to open does so as the key goes down; one that would fold waits to
//! see which of the two it is. Pure.

use std::time::Duration;

/// Held for longer than this, it is held on purpose.
pub(super) const HOLD: Duration = Duration::from_millis(350);

/// The shortcut as it is pressed now.
#[derive(Debug, Default)]
pub(super) struct Hold {
    /// The number of the last press, by which its time is told from an earlier one's.
    press: u64,
    now: Now,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Now {
    #[default]
    Up,
    /// Down, and not yet for long; `folds`: let go now, it folds the window.
    Down { folds: bool },
    /// Down for long: the microphone listens.
    Held,
}

/// What letting go comes to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Let {
    Nothing,
    Folds,
    /// The microphone is to stop.
    Said,
}

impl Hold {
    /// The key went down. The number is this press's, for [`Self::lasts`].
    pub(super) fn down(&mut self, folds: bool) -> u64 {
        self.press += 1;
        self.now = Now::Down { folds };
        self.press
    }

    /// [`HOLD`] has gone by since that press: whether it is still the one that is held.
    pub(super) fn lasts(&mut self, press: u64) -> bool {
        let is = self.press == press && matches!(self.now, Now::Down { .. });
        if is {
            self.now = Now::Held;
        }
        is
    }

    pub(super) fn up(&mut self) -> Let {
        match std::mem::take(&mut self.now) {
            Now::Held => Let::Said,
            Now::Down { folds: true } => Let::Folds,
            Now::Down { folds: false } | Now::Up => Let::Nothing,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Hold, Let};

    #[test]
    fn a_short_press_folds_what_is_open_as_it_is_let_go() {
        let mut hold = Hold::default();
        let press = hold.down(true);
        assert_eq!(hold.up(), Let::Folds);
        assert!(!hold.lasts(press), "it is let go by then");
        assert_eq!(hold.up(), Let::Nothing);
    }

    #[test]
    fn a_short_press_that_opened_it_leaves_it_open() {
        let mut hold = Hold::default();
        hold.down(false);
        assert_eq!(hold.up(), Let::Nothing);
    }

    #[test]
    fn held_it_speaks_and_folds_nothing() {
        for folds in [true, false] {
            let mut hold = Hold::default();
            let press = hold.down(folds);
            assert!(hold.lasts(press));
            assert!(!hold.lasts(press), "once");
            assert_eq!(hold.up(), Let::Said);
        }
    }

    #[test]
    fn the_time_of_an_earlier_press_is_not_the_next_ones() {
        let mut hold = Hold::default();
        let first = hold.down(true);
        hold.up();
        let second = hold.down(false);
        assert!(!hold.lasts(first));
        assert!(hold.lasts(second));
    }
}
