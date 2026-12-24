//! Where a page's native view stands in the window (TERM-136): the ui's place, in the page's CSS
//! pixels from the top-left of the app's own web view, turned into the frame of the page's view
//! in the window's content view, whose origin AppKit puts at the bottom-left unless the view is
//! flipped. The app's web view's own frame there carries any inset above it (a title bar the page
//! does not draw under), and its zoom turns CSS pixels into points. A page laid out at a size of
//! its own (a phone's) is drawn at that layout size and scaled down to fit its slot when larger,
//! centred and at the slot's top, by the page's zoom (the view's width over the layout's). Pure:
//! the native side reads the frames and sets them.

/// A rectangle in points or CSS pixels, its origin a corner as the context says.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub(crate) struct Rect {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// The app's own web view as the page's place is measured from it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Host {
    /// Its frame in the content view's coordinates.
    pub(crate) frame: Rect,
    /// Whether the content view's origin is its top-left.
    pub(crate) flipped: bool,
    /// Points per CSS pixel: the app's web view's zoom.
    pub(crate) zoom: f64,
}

/// The frame, in the content view's coordinates, of the slot the ui placed at `place` (CSS
/// pixels from the top-left of the app's web view).
pub(crate) fn slot_frame(host: Host, place: Rect) -> Rect {
    let zoom = if host.zoom.is_finite() && host.zoom > 0.0 {
        host.zoom
    } else {
        1.0
    };
    let width = place.width.max(0.0) * zoom;
    let height = place.height.max(0.0) * zoom;
    let x = host.frame.x + place.x * zoom;
    let below_top = place.y * zoom;
    let y = if host.flipped {
        host.frame.y + below_top
    } else {
        host.frame.y + host.frame.height - below_top - height
    };
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// The web view inside its slot (the slot's own unflipped coordinates), the size it lays the page
/// out at and the scale it draws it at: the slot's whole with no size asked; else the size asked,
/// scaled down to fit when it is larger, centred across and at the top.
pub(crate) fn fitted(slot: Rect, size: Option<(f64, f64)>) -> (Rect, (f64, f64), f64) {
    let Some((width, height)) = size.filter(|(w, h)| *w > 0.0 && *h > 0.0) else {
        let whole = Rect {
            x: 0.0,
            y: 0.0,
            width: slot.width,
            height: slot.height,
        };
        return (whole, (slot.width, slot.height), 1.0);
    };
    let scale = (slot.width / width)
        .min(slot.height / height)
        .clamp(0.0, 1.0);
    let (shown_width, shown_height) = (width * scale, height * scale);
    let frame = Rect {
        x: ((slot.width - shown_width) / 2.0).max(0.0),
        y: slot.height - shown_height,
        width: shown_width,
        height: shown_height,
    };
    (frame, (width, height), scale)
}

/// `cut` in the CSS pixels of the page placed at `place` and laid out at `size`; both are the ui's,
/// from the top-left of the app's web view.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn in_page(place: Rect, size: Option<(f64, f64)>, cut: Rect) -> Rect {
    let (view, (width, _), _) = fitted(place, size);
    let scale = if width > 0.0 && view.width > 0.0 {
        view.width / width
    } else {
        1.0
    };
    Rect {
        x: (cut.x - place.x - view.x) / scale,
        y: (cut.y - place.y - (place.height - view.y - view.height)) / scale,
        width: cut.width / scale,
        height: cut.height / scale,
    }
}

#[cfg(test)]
#[path = "geometry_tests.rs"]
mod tests;
