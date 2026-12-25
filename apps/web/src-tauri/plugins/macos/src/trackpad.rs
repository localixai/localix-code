//! The fingers on the trackpad, for the page that moves under them: the system says of each scroll
//! whether the fingers began it, lifted, or the scroll goes on by itself, and WebKit keeps that from
//! a page. Heard among the app's own events alone, which go on to their window untouched.

use std::cell::Cell;
use std::ptr::NonNull;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventPhase};

/// Whether the fingers are on the trackpad after a scroll in `phase`; `None` where it says nothing
/// new of them: a move, a glide of the system's own, a mouse's wheel.
fn fingers(phase: NSEventPhase) -> Option<bool> {
    if phase.contains(NSEventPhase::Began) {
        return Some(true);
    }
    phase
        .intersects(NSEventPhase::Ended | NSEventPhase::Cancelled)
        .then_some(false)
}

/// Calls `heard` with the address of the `NSWindow` scrolled and whether the fingers came down or
/// lifted, on the main thread, for the lifetime of the process.
pub fn follow_fingers(heard: Box<dyn Fn(usize, bool)>) {
    let on = Cell::new(false);
    let block = RcBlock::new(move |event: NonNull<NSEvent>| {
        // SAFETY: AppKit hands the monitor an event that lives through this call.
        let scroll = unsafe { event.as_ref() };
        if let Some(down) = fingers(scroll.phase())
            && on.replace(down) != down
            && let Some(window) =
                MainThreadMarker::new().and_then(|main_thread| scroll.window(main_thread))
        {
            heard(std::ptr::from_ref(&*window).addr(), down);
        }
        event.as_ptr()
    });
    // SAFETY: the block answers the very event it was handed, a valid pointer.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel, &block)
    };
    std::mem::forget(monitor);
}

#[cfg(test)]
mod tests {
    use super::{NSEventPhase, fingers};

    #[test]
    fn the_fingers_come_down_as_a_scroll_begins_and_lift_as_it_ends_or_is_taken() {
        assert_eq!(fingers(NSEventPhase::Began), Some(true));
        assert_eq!(fingers(NSEventPhase::Ended), Some(false));
        assert_eq!(fingers(NSEventPhase::Cancelled), Some(false));
    }

    #[test]
    fn a_move_a_glide_and_a_mouse_wheel_say_nothing_of_them() {
        // A glide and a wheel have no phase of the fingers' own.
        assert_eq!(fingers(NSEventPhase::None), None);
        assert_eq!(fingers(NSEventPhase::Changed), None);
        assert_eq!(fingers(NSEventPhase::MayBegin), None);
    }
}
