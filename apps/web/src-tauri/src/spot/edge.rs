//! Where the window stands: a clear strip along the whole of an edge of the screen the person works on, and how far along it the shelf is that its
//! page draws there, as they have dragged it. It is at the very edge, so it is placed by the whole screen and not by the room the Dock leaves; at the
//! top alone it hangs from the menu bar, which is not to be covered. The notch is a place of its own there: the shelf goes on from it, in the middle and up to
//! the very edge; a screen with none has it hang as at the top. Pure; points from the top left of the first screen.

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
    /// The camera's housing in the middle of the top edge.
    Notch,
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
    /// The notch it goes on from, where it is at one.
    pub(crate) notch: Option<Notch>,
}

/// A notch in the middle of an edge.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct Notch {
    pub(crate) deep: f64,
    pub(crate) long: f64,
}

/// How far along the edge its middle is, as a share of that: of whatever screen it comes to stand on.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Along(f64);

impl Default for Along {
    fn default() -> Self {
        Self(0.5)
    }
}

/// A screen: all of it, its room without the menu bar and the Dock, and the notch in it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Screen {
    pub(crate) whole: Rect,
    pub(crate) room: Rect,
    pub(crate) notch: Option<Rect>,
}

/// A place on a screen.
pub(crate) type Point = (f64, f64);

/// Less than this the pointer is to another edge, and the shelf still stays at its own: in a corner it would go to and fro.
const STAYS: f64 = 48.0;
/// So near the notch the pointer is at it, and so far from it the shelf that is there comes off.
const AT_NOTCH: f64 = 28.0;
const OFF_NOTCH: f64 = 84.0;

impl Edge {
    const ALL: [Self; 4] = [Self::Right, Self::Left, Self::Top, Self::Bottom];

    const fn is_upright(self) -> bool {
        matches!(self, Self::Right | Self::Left)
    }
}

impl Screen {
    /// The notch, for a shelf that is at it.
    fn notch_at(&self, edge: Edge) -> Option<Rect> {
        self.notch.filter(|_| edge == Edge::Notch)
    }

    /// What the shelf is held to at that edge.
    fn frame(&self, edge: Edge) -> Rect {
        if self.notch_at(edge).is_some() {
            return self.whole;
        }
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
        let at = self.frame(edge);
        if edge.is_upright() {
            (at.y, at.height)
        } else {
            (at.x, at.width)
        }
    }

    /// The middle of the shelf along its edge: all of its span is on the screen.
    fn middle(&self, of: Shelf, along: Along) -> f64 {
        let (from, long) = self.line(of.edge);
        if of.edge == Edge::Notch {
            let middle = |at: Rect| at.x + at.width / 2.0;
            return self.notch.map_or(from + long / 2.0, middle);
        }
        let half = (of.span / 2.0).min(long / 2.0);
        along
            .0
            .mul_add(long, from)
            .clamp(from + half, from + long - half)
    }

    /// The strip at that edge, so `deep`, or as deep as the screen is.
    pub(crate) fn strip(&self, edge: Edge, deep: f64) -> Rect {
        let frame = self.frame(edge);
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
            notch: self.notch_at(of.edge).map(|at| Notch {
                deep: at.height,
                long: at.width,
            }),
        }
    }

    /// Whether the pointer is at the notch, where the shelf is at `now`.
    fn is_at_notch(&self, now: Edge, (x, y): Point) -> bool {
        let near = if now == Edge::Notch {
            OFF_NOTCH
        } else {
            AT_NOTCH
        };
        self.notch.is_some_and(|at| {
            (at.x - near..at.x + at.width + near).contains(&x) && y < at.bottom() + near
        })
    }

    /// The edge the pointer is at, where the shelf is at `now`.
    pub(crate) fn nearest(&self, now: Edge, (x, y): Point) -> Edge {
        if self.is_at_notch(now, (x, y)) {
            return Edge::Notch;
        }
        // Where there is none it is at the top, and off it as from there.
        let was = now;
        let now = if now == Edge::Notch { Edge::Top } else { now };
        let at = self.frame(Edge::Top);
        let far = |edge| match edge {
            Edge::Right => at.x + at.width - x,
            Edge::Left => x - at.x,
            Edge::Top | Edge::Notch => y - at.y,
            Edge::Bottom => at.y + at.height - y,
        };
        let near = Edge::ALL.into_iter().fold(now, |near, edge| {
            let kept = if near == now { STAYS } else { 0.0 };
            if far(edge) + kept < far(near) {
                edge
            } else {
                near
            }
        });
        if was == Edge::Notch && self.notch.is_none() && near == Edge::Top {
            return was;
        }
        near
    }

    /// How far from the middle of the shelf it was taken at `at`.
    pub(crate) fn taken(&self, of: Shelf, along: Along, at: Point) -> f64 {
        coordinate(of.edge, at) - self.middle(of, along)
    }

    /// As far along the edge as the pointer has it, which took it that far `from` its middle.
    pub(crate) fn along(&self, edge: Edge, at: Point, from: f64) -> Along {
        if edge == Edge::Notch {
            return Along::default();
        }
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
        notch: None,
    };
    const NOTCHED: Screen = Screen {
        notch: Some(rect(628.0, 0.0, 185.0, 32.0)),
        ..SCREEN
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
                dock: 80.0,
                notch: None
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

    #[test]
    fn at_the_notch_it_goes_on_from_it_up_to_the_very_edge() {
        let of = shelf(Edge::Notch);
        assert_eq!(
            NOTCHED.strip(Edge::Notch, 800.0),
            rect(0.0, 0.0, 1440.0, 800.0)
        );
        let place = NOTCHED.place(of, Along(0.1), 800.0);
        assert_eq!(
            place.middle, 720.5,
            "it is where the notch is, wherever it was dragged before"
        );
        let notch = Notch {
            deep: 32.0,
            long: 185.0,
        };
        assert_eq!(place.notch, Some(notch));
        // At the top the same screen has it hang from the menu bar.
        assert_eq!(
            NOTCHED
                .place(shelf(Edge::Top), Along::default(), 800.0)
                .notch,
            None
        );
        // A screen with none has it in the middle there.
        let none = SCREEN.place(of, Along(0.1), 800.0);
        assert_eq!((none.middle, none.notch), (720.0, None));
        assert_eq!(SCREEN.strip(Edge::Notch, 800.0).y, 30.0);
    }

    #[test]
    fn it_is_dragged_into_the_notch_and_off_it() {
        let near = |now, x, y| NOTCHED.nearest(now, (x, y));
        assert_eq!(near(Edge::Right, 720.0, 20.0), Edge::Notch);
        assert_eq!(near(Edge::Right, 400.0, 40.0), Edge::Top);
        assert_eq!(near(Edge::Notch, 720.0, 100.0), Edge::Notch);
        assert_eq!(near(Edge::Notch, 720.0, 140.0), Edge::Top);
        assert_eq!(near(Edge::Notch, 1400.0, 500.0), Edge::Right);
        // With none to go to, it is at the top until it is taken elsewhere.
        assert_eq!(SCREEN.nearest(Edge::Notch, (300.0, 60.0)), Edge::Notch);
        assert_eq!(SCREEN.nearest(Edge::Notch, (1400.0, 500.0)), Edge::Right);
    }
}
