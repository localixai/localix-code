//! Where the card stands: the app counts from the top left of the first screen, the system from its foot.

use objc2::MainThreadMarker;
use objc2_app_kit::NSScreen;
use objc2_foundation::{NSPoint, NSRect, NSSize};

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

/// How high the first screen is.
pub(super) fn top() -> f64 {
    MainThreadMarker::new()
        .and_then(|main| NSScreen::screens(main).firstObject())
        .map_or(0.0, |screen| screen.frame().size.height)
}

/// A point of the system's, as the app counts.
pub(super) fn counted(at: NSPoint) -> (f64, f64) {
    (at.x, top() - at.y)
}

/// The system counts from the bottom of the first screen.
pub(super) fn placed(frame: Frame) -> NSRect {
    NSRect::new(
        NSPoint::new(frame.x, top() - frame.y - frame.height),
        NSSize::new(frame.width, frame.height),
    )
}
