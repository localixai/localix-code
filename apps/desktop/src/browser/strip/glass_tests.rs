//! The window's glass under what the strip lifts over the pages: what the page says of it.

use super::*;

#[test]
fn where_the_strip_wants_glass_is_a_rounded_rectangle_or_none() {
    // Where, how round, and whether only its bottom corners are (the search's list hangs
    // under its field).
    let under = |rect, radius, bottom| {
        Some(Click::Glass(Some(Under {
            rect,
            radius,
            bottom,
        })))
    };
    assert_eq!(
        click("glass 150 104 1240 212 10"),
        under((150, 104, 1240, 212), 10, false)
    );
    assert_eq!(
        click("glass 400 60 480 320 10 bottom"),
        under((400, 60, 480, 320), 10, true)
    );
    assert_eq!(click("glass none"), Some(Click::Glass(None)));
    for said in [
        "glass",
        "glass 1 2 3",
        "glass 1 2 3 4",
        "glass 1 2 3 4 invalid",
        "glass 1 2 3 4 5 top",
        "glass 1 2 3 4 5 bottom more",
    ] {
        assert_eq!(click(said), None, "{said}");
    }
}

#[test]
fn the_side_s_glass_is_said_at_the_window_s_points_its_shape_kept() {
    assert_eq!(
        moved("glass 10 40 300 200 10", (264.0, 38.0)),
        "glass 274 78 300 200 10"
    );
    assert_eq!(
        moved("glass 10 40 300 200 10 bottom", (264.0, 38.0)),
        "glass 274 78 300 200 10 bottom"
    );
}
