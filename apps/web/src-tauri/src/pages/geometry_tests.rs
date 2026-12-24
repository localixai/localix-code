//! A page's place from CSS pixels to the content view, flipped or not, and a size of its own.

use super::{Host, Rect, fitted, in_page, slot_frame};

const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

#[test]
fn an_unflipped_content_view_counts_from_its_bottom() {
    // The app's web view fills an 800x600 content view; the slot is 300x200, 40 from the top.
    let host = Host {
        frame: rect(0.0, 0.0, 800.0, 600.0),
        flipped: false,
        zoom: 1.0,
    };
    let frame = slot_frame(host, rect(100.0, 40.0, 300.0, 200.0));
    assert_eq!(frame, rect(100.0, 360.0, 300.0, 200.0));
}

#[test]
fn a_flipped_content_view_counts_from_its_top() {
    let host = Host {
        frame: rect(0.0, 0.0, 800.0, 600.0),
        flipped: true,
        zoom: 1.0,
    };
    assert_eq!(
        slot_frame(host, rect(100.0, 40.0, 300.0, 200.0)),
        rect(100.0, 40.0, 300.0, 200.0)
    );
}

#[test]
fn a_title_bar_above_the_apps_web_view_and_its_zoom_are_kept() {
    // The app's web view stands under a 28 pt bar: its frame is 572 high from the bottom.
    let host = Host {
        frame: rect(0.0, 0.0, 800.0, 572.0),
        flipped: false,
        zoom: 2.0,
    };
    let frame = slot_frame(host, rect(10.0, 20.0, 100.0, 50.0));
    assert_eq!(frame, rect(20.0, 572.0 - 40.0 - 100.0, 200.0, 100.0));
    // A zoom nobody set reads as none.
    let unset = Host { zoom: 0.0, ..host };
    assert_eq!(slot_frame(unset, rect(0.0, 0.0, 10.0, 10.0)).width, 10.0);
}

#[test]
fn a_size_of_its_own_is_laid_out_whole_and_scaled_down_to_fit() {
    let slot = rect(0.0, 0.0, 800.0, 600.0);
    assert_eq!(
        fitted(slot, None),
        (rect(0.0, 0.0, 800.0, 600.0), (800.0, 600.0), 1.0)
    );
    // A phone fits: drawn at its size, centred, at the top.
    assert_eq!(
        fitted(slot, Some((375.0, 667.0))).0.width,
        375.0 * (600.0 / 667.0)
    );
    let (small, layout, scale) = fitted(slot, Some((300.0, 400.0)));
    assert_eq!(small, rect(250.0, 200.0, 300.0, 400.0));
    assert_eq!((layout, scale), ((300.0, 400.0), 1.0));
    // A desktop wider than the slot: scaled down, laid out at its own width.
    let (wide, layout, scale) = fitted(slot, Some((1600.0, 900.0)));
    assert_eq!(wide, rect(0.0, 150.0, 800.0, 450.0));
    assert_eq!((layout, scale), ((1600.0, 900.0), 0.5));
}

#[test]
fn a_note_over_a_page_is_told_in_the_pages_own_pixels() {
    let place = rect(200.0, 100.0, 800.0, 600.0);
    let note = rect(300.0, 150.0, 320.0, 80.0);
    assert_eq!(in_page(place, None, note), rect(100.0, 50.0, 320.0, 80.0));
    // Laid out at twice the slot's width and drawn at half, at the slot's top.
    assert_eq!(
        in_page(place, Some((1600.0, 900.0)), note),
        rect(200.0, 100.0, 640.0, 160.0)
    );
    // A phone's size stands in the slot's middle.
    assert_eq!(
        in_page(place, Some((300.0, 400.0)), note),
        rect(-150.0, 50.0, 320.0, 80.0)
    );
}
