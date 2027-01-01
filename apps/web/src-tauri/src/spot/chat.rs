//! Where the chat stands in a window of Localix Code's: the window over other apps comes out of it and goes back to it. Pure.

use std::time::{Duration, Instant};

use super::place::Rect;

/// A place told longer ago is of another day: the person has gone elsewhere by themself since.
const FRESH: Duration = Duration::from_secs(10);

/// The place the next showing begins at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct From {
    at: Rect,
    since: Instant,
}

impl From {
    pub(super) const fn of(at: Rect, since: Instant) -> Self {
        Self { at, since }
    }

    /// The place, `now`; none, it was told too long ago. It is taken once: who asks has it, and it is no more.
    pub(super) fn taken(self, now: Instant) -> Option<Rect> {
        (now.saturating_duration_since(self.since) < FRESH).then_some(self.at)
    }
}

/// A place in a page, in its own pixels from the top left of what it shows, on the screens. `page`: where that corner stands, in
/// points from the top left of the first screen. None, it is no place: a chat that is not drawn has no size.
pub(crate) fn on_screen(page: (f64, f64), at: Rect) -> Option<Rect> {
    let is = [page.0, page.1, at.x, at.y, at.width, at.height]
        .iter()
        .all(|part| part.is_finite());
    (is && at.width > 0.0 && at.height > 0.0).then_some(Rect {
        x: page.0 + at.x,
        y: page.1 + at.y,
        ..at
    })
}

#[cfg(test)]
mod tests {
    use super::{FRESH, From, on_screen};
    use crate::spot::Rect;
    use std::time::{Duration, Instant};

    const AT: Rect = Rect {
        x: 300.0,
        y: 38.0,
        width: 700.0,
        height: 780.0,
    };

    #[test]
    fn a_place_in_the_page_is_told_from_the_first_screens_corner() {
        // On a screen to the left of the first and over it.
        let there = on_screen((-1200.0, -90.0), AT);
        assert_eq!(
            there,
            Some(Rect {
                x: -900.0,
                y: -52.0,
                ..AT
            })
        );
    }

    #[test]
    fn what_has_no_size_or_is_no_number_is_no_place() {
        assert_eq!(on_screen((0.0, 0.0), Rect { width: 0.0, ..AT }), None);
        assert_eq!(on_screen((0.0, 0.0), Rect { x: f64::NAN, ..AT }), None);
        assert_eq!(on_screen((f64::INFINITY, 0.0), AT), None);
    }

    #[test]
    fn a_place_is_good_for_ten_seconds_and_for_one_showing() {
        let now = Instant::now();
        let mut from = Some(From::of(AT, now));
        let soon = now + FRESH - Duration::from_millis(1);
        let mut take = |at| from.take().and_then(|from| from.taken(at));
        assert_eq!(take(soon), Some(AT));
        assert_eq!(take(soon), None, "once");
        assert_eq!(From::of(AT, now).taken(now + FRESH), None);
    }
}
