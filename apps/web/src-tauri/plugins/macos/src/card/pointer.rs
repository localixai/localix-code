//! The pointer on the card. The system tells a page of its own pointer only in a window that has the keys, and the folded
//! card has none: so what is under the page says where the pointer is. The shelf is dragged by any part of its body, along the edge it is
//! at, which is the app's to say (`Told::Slides`). A press that does not move is the page's.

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
    NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSTrackingArea, NSTrackingAreaOptions,
    NSView,
};
use objc2_foundation::{NSPoint, NSSize};

use super::place::counted;
use super::{Held, Told, with};

/// So far the pointer goes with its button down before it drags: a hand that presses shakes.
const SHAKES: f64 = 4.0;

/// A press on the card.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Press {
    /// Where the pointer was, on the screen.
    at: NSPoint,
    /// It is on the body of the shelf, which goes with the pointer once that has moved.
    holds: bool,
    drags: bool,
}

impl Press {
    /// The same press with the pointer at `now`; none, nothing goes with it.
    fn moved(self, now: NSPoint) -> Option<Self> {
        let (right, up) = (now.x - self.at.x, now.y - self.at.y);
        let drags = self.holds && (self.drags || right.hypot(up) >= SHAKES);
        drags.then_some(Self { drags, ..self })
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

/// The pointer moved there, or, none, has left. In a window that has the keys the page hears of its moves by itself: that the keys have come is
/// not told as if the pointer had gone.
fn over(event: Option<&NSEvent>) {
    with(|held| {
        super::parts::minds(held);
        if event.is_some() && held.panel.isKeyWindow() {
            return;
        }
        let at = event.map(|event| in_page(event.locationInWindow(), held.sight.bounds().size));
        if OVER.replace(at.is_some()) || at.is_some() {
            (held.panel.ivars())(Told::Points(at));
        }
    });
}

/// A point of the card, whose size is `room`, as its page counts, which fills it and begins at its top.
pub(super) const fn in_page(at: NSPoint, room: NSSize) -> (f64, f64) {
    (at.x, room.height - at.y)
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
                holds: super::parts::is_body(held, event.locationInWindow()),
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
                    (held.panel.ivars())(Told::Slid);
                }
            }
        }
    });
    hears
}

/// Whether the shelf goes with the pointer now.
fn follows(held: &Held, press: Press) -> bool {
    let now = NSEvent::mouseLocation();
    let Some(press) = press.moved(now) else {
        return false;
    };
    PRESS.set(Some(press));
    (held.panel.ivars())(Told::Slides(counted(press.at), counted(now)));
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
    fn the_page_fills_the_card_and_begins_at_its_top() {
        let room = NSSize::new(600.0, 900.0);
        assert_eq!(in_page(NSPoint::new(0.0, 900.0), room), (0.0, 0.0));
        assert_eq!(in_page(NSPoint::new(600.0, 0.0), room), (600.0, 900.0));
    }

    const DOWN: Press = Press {
        at: NSPoint::new(1310.0, 90.0),
        holds: false,
        drags: false,
    };

    #[test]
    fn a_press_takes_the_shelf_along_only_by_its_body() {
        let far = NSPoint::new(1290.0, 120.0);
        assert_eq!(DOWN.moved(far), None, "words are selected in the chat");
        let held = Press {
            holds: true,
            ..DOWN
        };
        let gone = held.moved(far);
        assert!(gone.is_some_and(|press| press.drags));
        // Back where it began it is still dragged.
        assert!(gone.and_then(|press| press.moved(DOWN.at)).is_some());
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
