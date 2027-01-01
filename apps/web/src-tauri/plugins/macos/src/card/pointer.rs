//! The pointer on the card. The system tells a page of its own pointer only in a window that has the keys, and the folded
//! card never has them: so what is under the page says where the pointer is, folded or open. The folded card is dragged by any part
//! of it, along the edge it is at, which is the app's to say (`Told::Slides`); the open one goes with the pointer, by ground of its
//! own, which only its page knows (`drag`). A press that does not move is the page's.

use std::cell::{Cell, RefCell};
use std::ptr::NonNull;

use block2::RcBlock;
use localix_steady::steady;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{
    AnyThread as _, DefinedClass as _, MainThreadMarker, MainThreadOnly, define_class, msg_send,
};
use objc2_app_kit::{
    NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSPanel, NSTrackingArea,
    NSTrackingAreaOptions, NSView,
};
use objc2_foundation::{NSPoint, NSRect, NSSize};

use super::place::{PAGE, counted, standing};
use super::{HAS, Held, Told, with};

/// So far the pointer goes with its button down before it drags: a hand that presses shakes.
const SHAKES: f64 = 4.0;

/// A press on the card.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Press {
    /// Where the pointer was, and the panel's lower right corner, on the screen: the page may draw the card wider on its way.
    at: NSPoint,
    corner: NSPoint,
    /// It holds the card, which goes with the pointer once that has moved.
    holds: bool,
    drags: bool,
}

impl Press {
    /// The same press with the pointer at `now`, and where the card's corner goes with it; none, it stays.
    fn moved(self, now: NSPoint) -> Option<(Self, NSPoint)> {
        let (right, up) = (now.x - self.at.x, now.y - self.at.y);
        let drags = self.holds && (self.drags || right.hypot(up) >= SHAKES);
        let to = NSPoint::new(self.corner.x + right, self.corner.y + up);
        drags.then_some((Self { drags, ..self }, to))
    }
}

thread_local! {
    static PRESS: Cell<Option<Press>> = const { Cell::new(None) };
    static WATCH: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    /// The page was told last that the pointer is over it.
    static OVER: Cell<bool> = const { Cell::new(false) };
}

define_class!(
    // SAFETY: NSView asks nothing of its subclasses that is not done here, and this one has no Drop.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "LocalixCardSight"]
    struct Sight;

    unsafe impl NSObjectProtocol for Sight {}

    impl Sight {
        #[unsafe(method(mouseEntered:))]
        fn entered(&self, event: &NSEvent) {
            steady(|| over(Some(event)));
        }

        #[unsafe(method(mouseMoved:))]
        fn moved(&self, event: &NSEvent) {
            steady(|| over(Some(event)));
        }

        #[unsafe(method(mouseExited:))]
        fn exited(&self, _event: &NSEvent) {
            steady(|| over(None));
        }
    }
);

/// A view that says where on it the pointer is, whichever window has the keys.
pub(super) fn sight(main: MainThreadMarker) -> Retained<NSView> {
    let view: Allocated<Sight> = Sight::alloc(main);
    let view = view.set_ivars(());
    // SAFETY: NSView's own `init`; the area's owner is the view that holds it, and both live as long.
    unsafe {
        let view: Retained<Sight> = msg_send![super(view), init];
        let area = NSTrackingArea::initWithRect_options_owner_userInfo(
            NSTrackingArea::alloc(),
            view.bounds(),
            NSTrackingAreaOptions::MouseEnteredAndExited
                | NSTrackingAreaOptions::MouseMoved
                | NSTrackingAreaOptions::ActiveAlways
                | NSTrackingAreaOptions::InVisibleRect,
            Some(&view),
            None,
        );
        view.addTrackingArea(&area);
        Retained::into_super(view)
    }
}

/// The pointer moved there, or, none, has left. In a window that has the keys the page hears of it by itself.
fn over(event: Option<&NSEvent>) {
    with(|held| {
        super::parts::minds(held);
        let event = event.filter(|_| !held.panel.isKeyWindow());
        let at = event.map(|event| {
            let room = held.cut.bounds().size;
            in_page(
                held.cut
                    .convertPoint_fromView(event.locationInWindow(), None),
                room,
            )
        });
        if OVER.replace(at.is_some()) || at.is_some() {
            (held.panel.ivars())(Told::Points(at));
        }
    });
}

/// A point of the card, whose size is `room`, as its page counts: that lies in the card's lower right corner, and begins at its top.
pub(super) const fn in_page(at: NSPoint, room: NSSize) -> (f64, f64) {
    (PAGE.width - room.width + at.x, PAGE.height - at.y)
}

/// The same point of the page as the card counts.
pub(super) const fn from_page((x, y): (f64, f64), room: NSSize) -> (f64, f64) {
    (x - PAGE.width + room.width, PAGE.height - y)
}

/// The button went down on ground of the page's own: the card goes with the pointer until it is let go, and what the pointer
/// has gone since it went down counts. Nothing, where it is up again by now.
pub fn drag() {
    if let Some(press) = PRESS.get() {
        PRESS.set(Some(Press {
            holds: true,
            ..press
        }));
    }
}

/// The button is down on the card.
pub(super) fn is_pressed() -> bool {
    PRESS.get().is_some()
}

/// The card is out of sight: nothing of the pointer is known.
pub(super) fn lost() {
    OVER.set(false);
    PRESS.set(None);
}

/// Listens to the presses on the card, until it is gone.
pub(super) fn drags() {
    let heard = RcBlock::new(|event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit hands the monitor a live event for the call.
        let told = steady(|| pressed(unsafe { event.as_ref() }));
        match told.unwrap_or(Hears::It) {
            Hears::It => event.as_ptr(),
            // The system takes it over as it is given back.
            Hears::Instead(other) => Retained::autorelease_ptr(other),
            Hears::Nothing => std::ptr::null_mut(),
        }
    });
    let mask =
        NSEventMask::LeftMouseDown | NSEventMask::LeftMouseDragged | NSEventMask::LeftMouseUp;
    // SAFETY: the handler returns the event it was handed, a new one that is autoreleased, or null, by which it goes no further.
    let watch = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &heard) };
    WATCH.set(watch);
}

pub(super) fn gone() {
    lost();
    if let Some(watch) = WATCH.take() {
        // SAFETY: it is what the system gave for a monitor, removed once.
        unsafe { NSEvent::removeMonitor(&watch) };
    }
}

/// What the page hears of an event.
enum Hears {
    It,
    Instead(Retained<NSEvent>),
    /// While the card is dragged: its page would select its words by it.
    Nothing,
}

fn pressed(event: &NSEvent) -> Hears {
    let mut hears = Hears::It;
    with(|held| {
        let kind = event.r#type();
        let ours = event.windowNumber() == held.panel.windowNumber();
        if kind == NSEventType::LeftMouseDown {
            PRESS.set(ours.then(|| Press {
                at: NSEvent::mouseLocation(),
                corner: corner(held.panel.frame()),
                holds: HAS.get().folded(),
                drags: false,
            }));
        } else if let Some(press) = PRESS.get() {
            if kind == NSEventType::LeftMouseDragged {
                if follows(held, press) {
                    hears = Hears::Nothing;
                }
            } else {
                PRESS.set(None);
                if press.drags {
                    hears = away(event).map_or(Hears::It, Hears::Instead);
                    (held.panel.ivars())(if HAS.get().folded() {
                        Told::Slid
                    } else {
                        Told::Moved(standing(held.panel.frame()))
                    });
                }
            }
        }
    });
    hears
}

/// The lower right corner.
fn corner(of: NSRect) -> NSPoint {
    NSPoint::new(of.origin.x + of.size.width, of.origin.y)
}

const fn cornered(size: NSSize, at: NSPoint) -> NSRect {
    NSRect::new(NSPoint::new(at.x - size.width, at.y), size)
}

/// Where the card goes: to `to`, or, while the open one is dragged, where the hand has it.
pub(super) fn held(panel: &NSPanel, to: NSRect) -> NSRect {
    if !HAS.get().folded() && PRESS.get().is_some_and(|press| press.drags) {
        cornered(to.size, corner(panel.frame()))
    } else {
        to
    }
}

/// Whether the card goes with the pointer now.
fn follows(held: &Held, press: Press) -> bool {
    let now = NSEvent::mouseLocation();
    let Some((press, to)) = press.moved(now) else {
        return false;
    };
    PRESS.set(Some(press));
    if HAS.get().folded() {
        (held.panel.ivars())(Told::Slides(counted(press.at), counted(now)));
        return true;
    }
    held.panel
        .setFrameOrigin(cornered(held.panel.frame().size, to).origin);
    true
}

/// The button let go far from everything in the page: a drag presses nothing there, and leaves nothing pressed.
fn away(event: &NSEvent) -> Option<Retained<NSEvent>> {
    NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
        NSEventType::LeftMouseUp,
        NSPoint::new(-10_000.0, -10_000.0),
        NSEventModifierFlags::empty(),
        event.timestamp(),
        event.windowNumber(),
        None,
        event.eventNumber(),
        1,
        0.0,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_card_drawn_wider_under_the_hand_keeps_its_corner() {
        let folded = NSRect::new(NSPoint::new(1300.0, 80.0), NSSize::new(108.0, 108.0));
        let wider = cornered(NSSize::new(132.0, 108.0), corner(folded));
        assert_eq!(wider.origin, NSPoint::new(1276.0, 80.0));
        assert_eq!(corner(wider), corner(folded));
    }

    #[test]
    fn the_page_lies_in_the_lower_right_corner_of_the_card() {
        let room = NSSize::new(400.0, 600.0);
        // The card's own upper left, and its lower right.
        assert_eq!(in_page(NSPoint::new(0.0, 600.0), room), (240.0, 40.0));
        assert_eq!(in_page(NSPoint::new(400.0, 0.0), room), (640.0, 640.0));
        assert_eq!(from_page((240.0, 40.0), room), (0.0, 600.0));
    }

    const DOWN: Press = Press {
        at: NSPoint::new(1310.0, 90.0),
        corner: NSPoint::new(1408.0, 80.0),
        holds: false,
        drags: false,
    };

    #[test]
    fn a_press_moves_the_card_only_where_it_holds_it() {
        let far = NSPoint::new(1290.0, 120.0);
        assert_eq!(DOWN.moved(far), None, "words are selected in the open card");
        let held = Press {
            holds: true,
            ..DOWN
        };
        // The page's word comes a moment after the pointer has begun to move: nothing of the way is lost.
        let gone = held.moved(far);
        assert_eq!(
            gone.map(|(press, to)| (press.drags, to)),
            Some((true, NSPoint::new(1388.0, 110.0)))
        );
        // Back where it began it is still dragged.
        let back = gone.and_then(|(press, _)| press.moved(DOWN.at));
        assert_eq!(back.map(|(_, to)| to), Some(DOWN.corner));
    }

    #[test]
    fn a_hand_that_shakes_drags_nothing() {
        let held = Press {
            holds: true,
            ..DOWN
        };
        assert_eq!(held.moved(NSPoint::new(1312.0, 93.0)), None);
        assert!(held.moved(NSPoint::new(1314.0, 90.0)).is_some());
    }
}
