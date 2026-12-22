//! A page's picture: the area of its view, how wide it is drawn, and its JPEG kept within bytes.

#![allow(clippy::unwrap_used, clippy::float_cmp)]

use super::{MOST_BYTES, MOST_EDGE, area_of, fitted, shot_of, width_for};
use crate::pages::geometry::Rect;

const VIEW: (f64, f64) = (1280.0, 800.0);

fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

#[test]
fn no_element_is_the_whole_view() {
    assert_eq!(
        area_of(None, 0.5, VIEW).unwrap(),
        rect(0.0, 0.0, 1280.0, 800.0)
    );
}

#[test]
fn an_elements_box_is_taken_to_points_at_the_pages_zoom() {
    let area = area_of(Some(rect(100.0, 40.0, 200.0, 30.0)), 0.5, VIEW).unwrap();
    assert_eq!(area, rect(50.0, 20.0, 100.0, 15.0));
}

#[test]
fn a_box_partly_out_of_the_view_is_cut_to_it() {
    let area = area_of(Some(rect(-20.0, 700.0, 100.0, 300.0)), 1.0, VIEW).unwrap();
    assert_eq!(area, rect(0.0, 700.0, 80.0, 100.0));
}

#[test]
fn a_box_out_of_sight_is_refused() {
    assert!(area_of(Some(rect(0.0, 900.0, 100.0, 50.0)), 1.0, VIEW).is_err());
    assert!(area_of(Some(rect(10.0, 10.0, 0.0, 0.0)), 1.0, VIEW).is_err());
    assert!(area_of(Some(rect(f64::NAN, 0.0, 10.0, 10.0)), 1.0, VIEW).is_err());
}

#[test]
fn a_picture_is_at_most_1440_pixels_on_its_longest_edge() {
    let whole = rect(0.0, 0.0, 1280.0, 800.0);
    assert_eq!(width_for(whole, 2.0) * 2.0, MOST_EDGE);
    let tall = rect(0.0, 0.0, 300.0, 1200.0);
    assert_eq!(width_for(tall, 2.0), 300.0 * MOST_EDGE / 2400.0);
    let small = rect(0.0, 0.0, 200.0, 100.0);
    assert_eq!(width_for(small, 2.0), 200.0);
}

#[test]
fn the_best_quality_within_the_bytes_is_kept() {
    let sized = |quality: f64| Some(vec![0_u8; (quality * 1_000_000.0) as usize]);
    let kept = fitted(sized).unwrap();
    assert!(kept.len() <= MOST_BYTES);
    assert_eq!(kept.len(), 500_000);
    let huge = |_quality: f64| Some(vec![0_u8; MOST_BYTES + 1]);
    assert_eq!(fitted(huge).unwrap().len(), MOST_BYTES + 1);
    assert_eq!(fitted(|_| None), None);
}

#[test]
fn a_shot_is_base64_jpeg_with_its_pixels() {
    let shot = shot_of(&[0xff, 0xd8, 0xff], (640, 400));
    assert_eq!(shot.data, "/9j/");
    assert_eq!(shot.mime_type, "image/jpeg");
    assert_eq!((shot.width, shot.height), (640, 400));
}
