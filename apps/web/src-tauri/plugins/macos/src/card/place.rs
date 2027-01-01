//! Where the card stands, and the panel round it: the app counts from the top left of the first screen, the system from its
//! foot, and the panel is larger than the card on each side.

use objc2::MainThreadMarker;
use objc2_app_kit::NSScreen;
use objc2_foundation::{NSPoint, NSRect, NSSize};

/// The page's size: no smaller than the card ever is (`spot.css`), nor the shelf at any edge (`shelf-room.ts`).
pub(super) const PAGE: NSSize = NSSize {
    width: 640.0,
    height: 640.0,
};
/// The window is larger than the card by this on each side, and clear there: the system draws a line round the square of a
/// window that has the keys, and the shadow needs the room.
pub(super) const MARGIN: f64 = 36.0;

/// Where it stands: from the top left of the first screen, in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    /// From the left.
    pub x: f64,
    /// From the top.
    pub y: f64,
    /// How wide it is.
    pub width: f64,
    /// How tall.
    pub height: f64,
}

pub(super) trait Inset {
    /// Smaller by `by` on each side.
    fn inset(self, by: f64) -> Self;
}

impl Inset for NSRect {
    fn inset(self, by: f64) -> Self {
        let NSRect { origin, size } = self;
        Self::new(
            NSPoint::new(origin.x + by, origin.y + by),
            NSSize::new(size.width - 2.0 * by, size.height - 2.0 * by),
        )
    }
}

/// How high the first screen is.
pub(super) fn top() -> f64 {
    MainThreadMarker::new()
        .and_then(|main| NSScreen::screens(main).firstObject())
        .map_or(0.0, |screen| screen.frame().size.height)
}

/// Where the card is in a panel at `at`.
pub(super) fn standing(at: NSRect) -> Frame {
    let NSRect { origin, size } = at.inset(MARGIN);
    Frame {
        x: origin.x,
        y: top() - origin.y - size.height,
        width: size.width,
        height: size.height,
    }
}

/// A point of the system's, as the app counts.
pub(super) fn counted(at: NSPoint) -> (f64, f64) {
    (at.x, top() - at.y)
}

/// The system counts from the bottom of the first screen.
pub(super) fn placed(frame: Frame) -> NSRect {
    let top = top();
    NSRect::new(
        NSPoint::new(frame.x, top - frame.y - frame.height),
        NSSize::new(frame.width, frame.height),
    )
    .inset(-MARGIN)
}
