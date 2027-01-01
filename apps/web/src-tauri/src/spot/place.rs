//! A place on the screens and the size of what stands there. Where the window does is `edge.rs`. Pure; points from the top left of the first
//! screen.

use serde::Deserialize;

/// A place on the screens, or in a page that tells one.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub(crate) struct Rect {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Rect {
    pub(crate) fn bottom(&self) -> f64 {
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

/// The room of the screen, one of `areas`, that has the middle of `at`; else of the first.
pub(crate) fn area_of(at: Rect, areas: &[Rect]) -> Option<Rect> {
    let (x, y) = (at.x + at.width / 2.0, at.y + at.height / 2.0);
    (areas.iter().find(|area| area.holds(x, y)))
        .or(areas.first())
        .copied()
}

#[cfg(test)]
mod tests {
    use super::{Rect, area_of};

    const SCREEN: Rect = rect(0.0, 25.0, 1440.0, 875.0);

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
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
