//! Where the window stands: a clear strip along the whole of an edge of the screen the person works on, and how far along it the shelf is that its
//! page draws there, as they have dragged it. It is at the very edge, so it is placed by the whole screen and not by the room the Dock leaves; at the
//! top alone it hangs from the menu bar, which is not to be covered. Pure; points from the top left of the first screen.

use serde::{Deserialize, Serialize};

use super::place::Rect;

/// An edge of a screen, as the page names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Edge {
    Right,
    Left,
    Top,
    Bottom,
}

/// The shelf as its page draws it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Shelf {
    pub(crate) edge: Edge,
    /// So much of it along the edge, about its middle, stays on the screen.
    pub(crate) span: f64,
}

/// The room the page has in the window, and where the middle of the shelf is along that.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct Place {
    pub(crate) deep: f64,
    pub(crate) long: f64,
    pub(crate) middle: f64,
    /// So much at its far end is the Dock's, which the chat leaves clear.
    pub(crate) dock: f64,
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
    fn middle(&self, of: Shelf, along: Along) -> f64 {
        let (from, long) = self.line(of.edge);
        let half = (of.span / 2.0).min(long / 2.0);
        along
            .0
            .mul_add(long, from)
            .clamp(from + half, from + long - half)
    }

    /// The strip at that edge, so `deep`, or as deep as the screen is.
    pub(crate) fn strip(&self, edge: Edge, deep: f64) -> Rect {
        let frame = self.frame();
        let width = if edge.is_upright() {
            deep.min(frame.width)
        } else {
            frame.width
        };
        let height = if edge.is_upright() {
            frame.height
        } else {
            deep.min(frame.height)
        };
        Rect {
            x: if edge == Edge::Right {
                frame.x + frame.width - width
            } else {
                frame.x
            },
            y: if edge == Edge::Bottom {
                frame.y + frame.height - height
            } else {
                frame.y
            },
            width,
            height,
        }
    }

    /// The page's room in that strip.
    pub(crate) fn place(&self, of: Shelf, along: Along, deep: f64) -> Place {
        let strip = self.strip(of.edge, deep);
        let (from, long) = self.line(of.edge);
        Place {
            deep: if of.edge.is_upright() {
                strip.width
            } else {
                strip.height
            },
            long,
            middle: self.middle(of, along) - from,
            dock: if of.edge.is_upright() {
                (self.whole.bottom() - self.room.bottom()).max(0.0)
            } else {
                0.0
            },
        }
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
    pub(crate) fn taken(&self, of: Shelf, along: Along, at: Point) -> f64 {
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
    const fn shelf(edge: Edge) -> Shelf {
        Shelf { edge, span: 200.0 }
    }

    #[test]
    fn it_is_the_whole_of_an_edge_and_hangs_from_the_menu_bar() {
        let at = |edge| SCREEN.strip(edge, 600.0);
        assert_eq!(at(Edge::Right), rect(840.0, 30.0, 600.0, 870.0));
        assert_eq!(at(Edge::Left), rect(0.0, 30.0, 600.0, 870.0));
        assert_eq!(at(Edge::Top), rect(0.0, 30.0, 1440.0, 600.0));
        // Over the Dock, and not over the room it leaves.
        assert_eq!(at(Edge::Bottom), rect(0.0, 300.0, 1440.0, 600.0));
        // No deeper than the screen.
        assert_eq!(SCREEN.strip(Edge::Top, 2000.0).height, 870.0);
    }

    #[test]
    fn the_shelf_is_in_the_middle_of_its_strip_and_whole_at_its_end() {
        let of = shelf(Edge::Right);
        let place = SCREEN.place(of, Along::default(), 600.0);
        assert_eq!(
            place,
            Place {
                deep: 600.0,
                long: 870.0,
                middle: 435.0,
                dock: 80.0
            }
        );
        assert_eq!(SCREEN.place(of, Along(1.0), 600.0).middle, 770.0);
        // One longer than its edge is in the middle of it.
        let long = Shelf {
            edge: Edge::Left,
            span: 2000.0,
        };
        assert_eq!(SCREEN.place(long, Along(0.1), 600.0).middle, 435.0);
    }

    #[test]
    fn dragged_it_goes_along_with_the_hand_that_took_it_by_its_end() {
        let of = shelf(Edge::Right);
        let from = SCREEN.taken(of, Along::default(), (1430.0, 505.0));
        assert_eq!(from, 40.0);
        let along = SCREEN.along(Edge::Right, (1420.0, 605.0), from);
        let middle = SCREEN.place(of, along, 600.0).middle;
        assert!((middle - 535.0).abs() < 1e-9);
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
}
