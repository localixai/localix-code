//! Where the open card stands: in the lower right corner of the screen the person works on, or where they dragged it, so that it is
//! always in one place and never over what they are at. Folded it is at an edge (`edge.rs`). Pure; points from the top left of
//! the first screen.

use serde::{Deserialize, Serialize};

/// A place on the screens, or in a page that tells one.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub(crate) struct Rect {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Rect {
    fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub(crate) fn holds(&self, x: f64, y: f64) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..self.bottom()).contains(&y)
    }
}

/// The window as its page drew it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Size {
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// Between the card and the edges of the screen.
const GAP: f64 = 8.0;

/// The room of the screen, one of `areas`, that has the middle of `at`; else of the first.
pub(crate) fn area_of(at: Rect, areas: &[Rect]) -> Option<Rect> {
    let (x, y) = (at.x + at.width / 2.0, at.y + at.height / 2.0);
    (areas.iter().find(|area| area.holds(x, y)))
        .or(areas.first())
        .copied()
}

/// So near an edge of the screen a dragged card goes to it.
const NEAR: f64 = 24.0;

/// As tall as the card gets: its foot is never so high that it would have no room to grow.
const TALLEST: f64 = 640.0;

/// How far the card's lower right corner is from that of the screen's room, less the gap: none, until it is dragged.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Corner {
    right: f64,
    foot: f64,
}

/// The corner of a card that was dragged to `at`.
pub(crate) fn corner_of(area: Rect, at: Rect) -> Corner {
    let snapped = |far: f64, most: f64| {
        let far = far.clamp(0.0, most.max(0.0));
        if far < NEAR { 0.0 } else { far }
    };
    Corner {
        right: snapped(
            area.x + area.width - GAP - at.x - at.width,
            area.width - 2.0 * GAP - at.width,
        ),
        foot: snapped(
            area.bottom() - GAP - at.bottom(),
            area.height - 2.0 * GAP - TALLEST,
        ),
    }
}

/// The card in a screen's room: it grows up and to the left from its corner, and never past the room's edges.
pub(crate) fn corner(area: Rect, of: Corner, size: Size) -> Rect {
    let height = size.height.min(area.height - 2.0 * GAP);
    let x = area.x + area.width - GAP - of.right - size.width;
    let y = area.bottom() - GAP - of.foot - height;
    Rect {
        x: x.max(area.x + GAP),
        y: y.max(area.y + GAP),
        width: size.width,
        height,
    }
}

#[cfg(test)]
mod tests {
    use super::{Corner, Rect, Size, area_of, corner, corner_of};

    const SCREEN: Rect = rect(0.0, 25.0, 1440.0, 875.0);

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    const fn size(width: f64, height: f64) -> Size {
        Size { width, height }
    }

    #[test]
    fn it_is_in_the_lower_right_corner_and_grows_up_from_its_foot() {
        let one = corner(SCREEN, Corner::default(), size(280.0, 36.0));
        assert_eq!(one, rect(1152.0, 856.0, 280.0, 36.0));
        let open = corner(SCREEN, Corner::default(), size(444.0, 300.0));
        assert_eq!((open.y + open.height, open.x + open.width), (892.0, 1432.0));
    }

    #[test]
    fn dragged_it_opens_where_it_was_left() {
        let folded = size(36.0, 36.0);
        let left = rect(700.0, 780.0, 36.0, 36.0);
        let there = corner_of(SCREEN, left);
        assert_eq!(corner(SCREEN, there, folded), left);
        let open = corner(SCREEN, there, size(440.0, 300.0));
        assert_eq!((open.x + open.width, open.y + open.height), (736.0, 816.0));
        // Near the corner it goes to it, and too high it comes down as far as it needs to grow.
        assert_eq!(
            corner_of(SCREEN, rect(1380.0, 850.0, 36.0, 36.0)),
            Corner::default()
        );
        let high = corner(
            SCREEN,
            corner_of(SCREEN, rect(8.0, 40.0, 36.0, 36.0)),
            size(440.0, 640.0),
        );
        assert_eq!(high, rect(8.0, 33.0, 440.0, 640.0));
    }

    #[test]
    fn it_never_leaves_its_screen() {
        let low = rect(0.0, 0.0, 800.0, 200.0);
        assert_eq!(
            corner(low, Corner::default(), size(444.0, 500.0)),
            rect(348.0, 8.0, 444.0, 184.0)
        );
    }

    #[test]
    fn it_is_on_the_screen_of_the_place() {
        let other = rect(1440.0, 0.0, 1000.0, 800.0);
        let at = rect(1500.0, 100.0, 200.0, 20.0);
        assert_eq!(area_of(at, &[SCREEN, other]), Some(other));
        assert_eq!(
            area_of(rect(9000.0, 0.0, 1.0, 1.0), &[SCREEN, other]),
            Some(SCREEN)
        );
        assert_eq!(area_of(at, &[]), None);
    }
}
