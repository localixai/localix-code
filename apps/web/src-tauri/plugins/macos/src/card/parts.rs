//! Which parts of the card take the pointer. The system lets a press through a window where nothing is drawn, but not through a page:
//! the clear room round the shelf would keep what is meant for the app under it. So the page says where it has drawn the shelf, and
//! the window takes the pointer only over that. It is told of the pointer's moves all the same. Once it was said for a window the
//! system decides nothing for it any more, so it is said for the open card too: all of it, and nothing of the clear strip round it.

use std::cell::RefCell;

use objc2_app_kit::NSEvent;
use objc2_foundation::{NSPoint, NSRect, NSSize};

use super::place::{Inset as _, MARGIN};
use super::pointer::{from_page, in_page, is_pressed};
use super::{Frame, HAS, Held, with};

thread_local! {
    static DRAWN: RefCell<Vec<Frame>> = const { RefCell::new(Vec::new()) };
}

fn holds(part: &Frame, (x, y): (f64, f64)) -> bool {
    (part.x..part.x + part.width).contains(&x) && (part.y..part.y + part.height).contains(&y)
}

/// The page has drawn the folded card here, each from the page's top left.
pub fn parts(drawn: Vec<Frame>) {
    DRAWN.set(drawn);
    with(minds);
}

/// Where the folded card was drawn last, on the screen, in a panel's frame round it: the card of a session where one stands, since that is what
/// was pressed, else the body at the edge. None, nothing of it was drawn.
pub(super) fn mouth(held: &Held) -> Option<NSRect> {
    let part = DRAWN.with_borrow(|drawn| drawn.last().copied())?;
    let (x, y) = from_page((part.x, part.y + part.height), held.cut.bounds().size);
    let at = held.cut.convertPoint_toView(NSPoint::new(x, y), None);
    let at = held.panel.convertPointToScreen(at);
    Some(NSRect::new(at, NSSize::new(part.width, part.height)).inset(-MARGIN))
}

/// Goes by where the pointer is now. Not while it is pressed: what it went down on has it until it is up.
pub(super) fn minds(held: &Held) {
    if is_pressed() {
        return;
    }
    let at = (held.panel).convertPointFromScreen(NSEvent::mouseLocation());
    let at = held.cut.convertPoint_fromView(at, None);
    let takes = if HAS.get().folded() {
        let at = in_page(at, held.cut.bounds().size);
        DRAWN.with_borrow(|drawn| drawn.iter().any(|part| holds(part, at)))
    } else {
        let NSPoint { x, y } = at;
        let size = held.cut.bounds().size;
        (0.0..size.width).contains(&x) && (0.0..size.height).contains(&y)
    };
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
