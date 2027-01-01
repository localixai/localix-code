//! Where the shelf stands that the window folds to: at an edge of the screen the person works on, as far along it as they have
//! dragged it. It grows out of the very edge, so it is placed by the whole screen and not by the room the Dock leaves; at the top
//! alone it hangs from the menu bar, which is not to be covered. Pure; points from the top left of the first screen.

use serde::{Deserialize, Serialize};

use super::place::{Rect, Size};

/// An edge of a screen, as the page names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Edge {
    Right,
    Left,
    Top,
    Bottom,
}

/// The window as its page folds it.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub(crate) struct Folded {
    pub(crate) edge: Edge,
    /// So much of it along the edge, from its middle, stays on the screen: it is larger, and clear there.
    pub(crate) span: f64,
}

/// How far along the edge its middle is, as a share of that: of whatever screen it comes to stand on.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Along(f64);

impl Default for Along {
    fn default() -> Self {
        Self(0.5)
    }
}

/// A screen: all of it, and its room without the menu bar and the Dock.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Screen {
    pub(crate) whole: Rect,
    pub(crate) room: Rect,
}

/// A place on a screen.
pub(crate) type Point = (f64, f64);

/// Less than this the pointer is to another edge, and the shelf still stays at its own: in a corner it would go to and fro.
const STAYS: f64 = 48.0;
/// What an open window comes out of: as deep and as long as a shelf is.
const MOUTH: (f64, f64) = (62.0, 120.0);

impl Edge {
    const ALL: [Self; 4] = [Self::Right, Self::Left, Self::Top, Self::Bottom];

    const fn is_upright(self) -> bool {
        matches!(self, Self::Right | Self::Left)
    }
}

impl Screen {
    /// What the shelf is held to.
    fn frame(&self) -> Rect {
        let Rect { y, height, .. } = self.whole;
        let top = self.room.y.max(y);
        Rect {
            y: top,
            height: height - (top - y),
            ..self.whole
        }
    }

    /// Where the edge begins, and how long it is.
    fn line(&self, edge: Edge) -> (f64, f64) {
        let at = self.frame();
        if edge.is_upright() {
            (at.y, at.height)
        } else {
            (at.x, at.width)
        }
    }

    /// The middle of the shelf along its edge: all of its span is on the screen.
    fn middle(&self, of: Folded, along: Along) -> f64 {
        let (from, long) = self.line(of.edge);
        let half = (of.span / 2.0).min(long / 2.0);
        along
            .0
            .mul_add(long, from)
            .clamp(from + half, from + long - half)
    }

    /// The place of that size at the edge, its middle there.
    fn at(&self, edge: Edge, middle: f64, Size { width, height }: Size) -> Rect {
        let frame = self.frame();
        let (x, y) = match edge {
            Edge::Right => (frame.x + frame.width - width, middle - height / 2.0),
            Edge::Left => (frame.x, middle - height / 2.0),
            Edge::Top => (middle - width / 2.0, frame.y),
            Edge::Bottom => (middle - width / 2.0, frame.y + frame.height - height),
        };
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    /// Where the shelf is that its page drew at that size.
    pub(crate) fn shelf(&self, of: Folded, along: Along, size: Size) -> Rect {
        self.at(of.edge, self.middle(of, along), size)
    }

    /// What the open window comes out of.
    pub(crate) fn mouth(&self, of: Folded, along: Along) -> Rect {
        let (deep, long) = MOUTH;
        let (width, height) = if of.edge.is_upright() {
            (deep, long)
        } else {
            (long, deep)
        };
        self.at(of.edge, self.middle(of, along), Size { width, height })
    }

    /// The edge the pointer is at, where the shelf is at `now`.
    pub(crate) fn nearest(&self, now: Edge, (x, y): Point) -> Edge {
        let at = self.frame();
        let far = |edge| match edge {
            Edge::Right => at.x + at.width - x,
            Edge::Left => x - at.x,
            Edge::Top => y - at.y,
            Edge::Bottom => at.y + at.height - y,
        };
        Edge::ALL.into_iter().fold(now, |near, edge| {
            let kept = if near == now { STAYS } else { 0.0 };
            if far(edge) + kept < far(near) {
                edge
            } else {
                near
            }
        })
    }

    /// How far from the middle of the shelf it was taken at `at`.
    pub(crate) fn taken(&self, of: Folded, along: Along, at: Point) -> f64 {
        coordinate(of.edge, at) - self.middle(of, along)
    }

    /// As far along the edge as the pointer has it, which took it that far `from` its middle.
    pub(crate) fn along(&self, edge: Edge, at: Point, from: f64) -> Along {
        let (begins, long) = self.line(edge);
        Along(((coordinate(edge, at) - from - begins) / long.max(1.0)).clamp(0.0, 1.0))
    }
}

const fn coordinate(edge: Edge, (x, y): Point) -> f64 {
    if edge.is_upright() { y } else { x }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    const SCREEN: Screen = Screen {
        whole: rect(0.0, 0.0, 1440.0, 900.0),
        room: rect(0.0, 30.0, 1440.0, 790.0),
    };
    const SIZE: Size = Size {
        width: 400.0,
        height: 600.0,
    };

    const fn folded(edge: Edge) -> Folded {
        Folded { edge, span: 200.0 }
    }

    #[test]
    fn it_grows_out_of_the_very_edge_and_hangs_from_the_menu_bar() {
        let at = |edge, size| SCREEN.shelf(folded(edge), Along::default(), size);
        assert_eq!(at(Edge::Right, SIZE), rect(1040.0, 165.0, 400.0, 600.0));
        assert_eq!(at(Edge::Left, SIZE), rect(0.0, 165.0, 400.0, 600.0));
        assert_eq!(at(Edge::Top, SIZE), rect(520.0, 30.0, 400.0, 600.0));
        // Over the Dock, and not over the room it leaves.
        assert_eq!(at(Edge::Bottom, SIZE).y + 600.0, 900.0);
    }

    #[test]
    fn what_is_drawn_stays_on_the_screen_though_its_clear_room_does_not() {
        let end = SCREEN.shelf(folded(Edge::Right), Along(1.0), SIZE);
        assert_eq!(end.y + SIZE.height / 2.0, 800.0);
        // One longer than its edge is in the middle of it.
        let long = Folded {
            edge: Edge::Left,
            span: 2000.0,
        };
        let middle = SCREEN.shelf(long, Along(0.1), SIZE).y + SIZE.height / 2.0;
        assert_eq!(middle, 465.0);
    }

    #[test]
    fn dragged_it_goes_along_with_the_hand_that_took_it_by_its_end() {
        let of = folded(Edge::Right);
        let from = SCREEN.taken(of, Along::default(), (1430.0, 505.0));
        assert_eq!(from, 40.0);
        let along = SCREEN.along(Edge::Right, (1420.0, 605.0), from);
        let at = SCREEN.shelf(of, along, SIZE);
        assert!((at.y + SIZE.height / 2.0 - 565.0).abs() < 1e-9);
    }

    #[test]
    fn it_goes_to_the_edge_the_hand_is_at_and_not_to_and_fro_in_a_corner() {
        let near = |now, x, y| SCREEN.nearest(now, (x, y));
        assert_eq!(near(Edge::Right, 1400.0, 500.0), Edge::Right);
        assert_eq!(near(Edge::Right, 60.0, 500.0), Edge::Left);
        assert_eq!(near(Edge::Right, 700.0, 860.0), Edge::Bottom);
        assert_eq!(near(Edge::Right, 700.0, 60.0), Edge::Top);
        // As near to one as to the other, it stays.
        assert_eq!(near(Edge::Right, 1420.0, 890.0), Edge::Right);
        assert_eq!(near(Edge::Bottom, 1430.0, 880.0), Edge::Bottom);
    }

    #[test]
    fn the_open_window_comes_out_of_the_shelf() {
        let mouth = SCREEN.mouth(folded(Edge::Right), Along::default());
        assert_eq!(mouth, rect(1378.0, 405.0, 62.0, 120.0));
        let under = SCREEN.mouth(folded(Edge::Bottom), Along::default());
        assert_eq!((under.width, under.height), (120.0, 62.0));
    }
}
