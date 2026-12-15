//! A page's place on Android: the ui's CSS pixels turned into the phone's pixels by the density
//! and the app's web view's place, and a size of its own laid out whole and scaled down to fit.

use super::{Laid, Screen, laid};
use crate::pages::geometry::Rect;

const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// The app's web view 1080x2000 pixels, 60 below the container's top, at density 3.
const SCREEN: Screen = Screen {
    x: 0.0,
    y: 60.0,
    width: 1080.0,
    height: 2000.0,
    density: 3.0,
};

#[test]
fn a_place_in_css_pixels_is_laid_in_the_phones_pixels() {
    let laid = laid(SCREEN, rect(10.0, 100.0, 300.0, 400.0), None);
    assert_eq!(
        laid,
        Laid {
            slot: rect(30.0, 360.0, 900.0, 1200.0),
            view: rect(0.0, 0.0, 900.0, 1200.0),
            layout: (900.0, 1200.0),
            scale: 1.0,
        }
    );
}

#[test]
fn a_size_larger_than_its_slot_is_scaled_down_whole_at_the_slots_top() {
    // A 600x800 CSS page in a 300x600 CSS slot: half its size, centred across, at the top.
    let laid = laid(SCREEN, rect(0.0, 0.0, 300.0, 600.0), Some((600.0, 800.0)));
    assert_eq!(laid.slot, rect(0.0, 60.0, 900.0, 1800.0));
    assert_eq!(laid.layout, (1800.0, 2400.0), "laid out at its own size");
    assert!((laid.scale - 0.5).abs() < 1e-9);
    assert_eq!(laid.view, rect(0.0, 0.0, 900.0, 1200.0));
}

#[test]
fn a_size_smaller_than_its_slot_is_never_enlarged() {
    let laid = laid(SCREEN, rect(0.0, 0.0, 400.0, 600.0), Some((200.0, 300.0)));
    assert!((laid.scale - 1.0).abs() < 1e-9);
    assert_eq!(laid.layout, (600.0, 900.0));
    assert_eq!(
        laid.view,
        rect(300.0, 0.0, 600.0, 900.0),
        "centred across, at the top"
    );
}

#[test]
fn a_density_that_is_no_number_counts_as_one() {
    let screen = Screen {
        density: f64::NAN,
        ..SCREEN
    };
    let laid = laid(screen, rect(1.0, 2.0, 3.0, 4.0), None);
    assert_eq!(laid.slot, rect(1.0, 62.0, 3.0, 4.0));
}
