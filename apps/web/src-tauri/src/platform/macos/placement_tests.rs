//! Tests of where a kept window opens: as left where it is in reach, made to fit a smaller
//! screen, and where it would have opened when its screen is gone; a file that does not read
//! keeps nothing.

use super::{Rect, placed, read};

const SCREEN: Rect = Rect {
    x: 0.0,
    y: 25.0,
    width: 1512.0,
    height: 900.0,
};

const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

#[test]
fn a_window_in_reach_opens_as_it_was_left() {
    let kept = rect(200.0, 120.0, 900.0, 600.0);
    assert_eq!(placed(&[SCREEN], kept), Some(kept));
}

#[test]
fn a_window_larger_than_its_screen_now_fits_it_from_its_corner() {
    let kept = rect(100.0, 100.0, 2400.0, 1300.0);
    assert_eq!(placed(&[SCREEN], kept), Some(SCREEN));
}

#[test]
fn a_window_whose_screen_is_gone_opens_where_it_would_have() {
    // Left on a second screen to the right, which is no longer there.
    assert_eq!(placed(&[SCREEN], rect(1700.0, 100.0, 900.0, 600.0)), None);
    // Only a sliver of its bar on the screen: out of reach.
    assert_eq!(placed(&[SCREEN], rect(1450.0, 100.0, 900.0, 600.0)), None);
    assert_eq!(placed(&[], rect(100.0, 100.0, 900.0, 600.0)), None);
}

#[test]
fn a_window_on_the_second_screen_opens_there() {
    let second = rect(1512.0, 0.0, 1920.0, 1055.0);
    let kept = rect(1800.0, 200.0, 1000.0, 700.0);
    assert_eq!(placed(&[SCREEN, second], kept), Some(kept));
}

#[test]
fn the_file_keeps_each_window_by_name_and_nothing_that_does_not_read() {
    let kept = read(
        r#"{"main":{"x":10,"y":30,"width":900,"height":600},"w2":{"x":0,"y":0,"width":0,"height":5}}"#,
    );
    assert_eq!(kept.len(), 1);
    assert_eq!(kept.get("main"), Some(&rect(10.0, 30.0, 900.0, 600.0)));
    assert!(read("{not json").is_empty());
}
