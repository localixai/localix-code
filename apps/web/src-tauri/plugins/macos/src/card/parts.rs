//! Which parts of the card take the pointer. The system lets a press through a window where nothing is drawn, but not through a page:
//! the clear strip round the shelf would keep what is meant for the app under it. So the page says where it has drawn what, the body of the
//! shelf first, and the window takes the pointer only over that. It is told of the pointer's moves all the same.

use std::cell::RefCell;

use objc2_app_kit::NSEvent;
use objc2_foundation::NSPoint;

use super::pointer::{in_page, is_pressed};
use super::{Frame, Held, clear, with};

thread_local! {
    static DRAWN: RefCell<Vec<Frame>> = const { RefCell::new(Vec::new()) };
}

fn holds(part: &Frame, (x, y): (f64, f64)) -> bool {
    (part.x..part.x + part.width).contains(&x) && (part.y..part.y + part.height).contains(&y)
}

/// The page has drawn these, each from its top left.
pub fn parts(drawn: Vec<Frame>) {
    DRAWN.set(drawn);
    with(minds);
}

/// Where the pointer is in the page now.
fn pointed(held: &Held) -> (f64, f64) {
    let at = (held.panel).convertPointFromScreen(NSEvent::mouseLocation());
    in_page(at, held.sight.bounds().size)
}

/// Whether the pointer is on the body of the shelf, by which that is taken along.
pub(super) fn is_body(held: &Held, at: NSPoint) -> bool {
    let at = in_page(at, held.sight.bounds().size);
    DRAWN.with_borrow(|drawn| drawn.first().is_some_and(|body| holds(body, at)))
}

/// Goes by where the pointer is now. Not while it is pressed: what it went down on has it until it is up.
pub(super) fn minds(held: &Held) {
    if is_pressed() {
        return;
    }
    let at = pointed(held);
    let takes =
        !clear::is_going() && DRAWN.with_borrow(|drawn| drawn.iter().any(|part| holds(part, at)));
    if held.panel.ignoresMouseEvents() == takes {
        held.panel.setIgnoresMouseEvents(!takes);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_has_its_first_edge_and_not_its_last() {
        let part = Frame {
            x: 578.0,
            y: 300.0,
            width: 62.0,
            height: 120.0,
        };
        assert!(holds(&part, (578.0, 300.0)) && holds(&part, (639.5, 419.0)));
        assert!(!holds(&part, (640.0, 310.0)) && !holds(&part, (577.0, 310.0)));
    }
}
