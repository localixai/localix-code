//! Where a page's view stands on Android (TERM-136): the ui's place, in CSS pixels from the
//! top-left of the app's web view, laid in the phone's pixels inside the container both views are
//! children of (`PagesPlugin.kt`), whose origin is its top-left. The app's web view's own place
//! there carries the bars' padding, and the screen's density turns CSS pixels into pixels. A page
//! laid out at a size of its own is laid out whole at that size and scaled down to fit its slot
//! when larger, centred across and at the slot's top, as on the Mac (`geometry.rs`, which does
//! the arithmetic for both). Pure: the Kotlin side reads the screen and sets the frames.

use serde::{Deserialize, Serialize};

use super::geometry::{Host, Rect, fitted, slot_frame};

/// The app's web view in the pages' container, in pixels, and pixels per CSS pixel.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub(crate) struct Screen {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
    pub(crate) density: f64,
}

/// A page as Android lays it, in pixels: its slot in the container (the page clipped to it), its
/// view inside the slot from the slot's top-left, the size the view lays the page out at, and the
/// scale it is drawn at (the view's width over the layout's).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub(crate) struct Laid {
    pub(crate) slot: Rect,
    pub(crate) view: Rect,
    pub(crate) layout: (f64, f64),
    pub(crate) scale: f64,
}

/// Page laid at `place` (CSS pixels) on `screen`, at `size` (CSS pixels) or its slot's.
pub(crate) fn laid(screen: Screen, place: Rect, size: Option<(f64, f64)>) -> Laid {
    let density = if screen.density.is_finite() && screen.density > 0.0 {
        screen.density
    } else {
        1.0
    };
    let host = Host {
        frame: Rect {
            x: screen.x,
            y: screen.y,
            width: screen.width,
            height: screen.height,
        },
        flipped: true,
        zoom: density,
    };
    let slot = slot_frame(host, place);
    let size = size.map(|(width, height)| (width * density, height * density));
    // `fitted` counts the view's place from the slot's bottom, as AppKit does: from its top here.
    let (view, layout) = fitted(slot, size);
    let view = Rect {
        y: slot.height - view.y - view.height,
        ..view
    };
    let scale = if layout.0 > 0.0 {
        view.width / layout.0
    } else {
        1.0
    };
    Laid {
        slot,
        view,
        layout,
        scale,
    }
}

#[cfg(test)]
#[path = "laid_tests.rs"]
mod tests;
