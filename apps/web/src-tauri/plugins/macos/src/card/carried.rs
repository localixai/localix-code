//! What is dragged out of another app, as a file is. The card lets the pointer through where nothing is drawn, and at rest the shelf is a sliver
//! nobody could hit with a file in the hand; and of a drag the system tells no moves by which the card would know where the pointer is. So
//! while a button is down in another app the card takes what comes near the shelf too. A press that began elsewhere is that app's to its end,
//! so nothing is taken from it but what is dropped, which the page hears of by itself as it does in any window.

use std::cell::{Cell, RefCell};
use std::ptr::NonNull;

use block2::RcBlock;
use localix_steady::steady;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};

use super::{parts, with};

thread_local! {
    static WATCH: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    static DRAGS: Cell<bool> = const { Cell::new(false) };
}

/// Something is dragged in another app, be it a file, its window or a selection.
pub(super) fn is_on() -> bool {
    DRAGS.get()
}

/// Listens to the drags in other apps, which needs no leave of the system's, until the card is gone.
pub(super) fn follow() {
    let heard = RcBlock::new(|event: NonNull<NSEvent>| {
        // SAFETY: AppKit hands the monitor a live event for the call.
        let drags = unsafe { event.as_ref() }.r#type() == NSEventType::LeftMouseDragged;
        steady(|| {
            if DRAGS.replace(drags) || drags {
                with(parts::minds);
            }
        });
    });
    WATCH.set(NSEvent::addGlobalMonitorForEventsMatchingMask_handler(
        NSEventMask::LeftMouseDragged | NSEventMask::LeftMouseUp,
        &heard,
    ));
}

pub(super) fn gone() {
    DRAGS.set(false);
    if let Some(watch) = WATCH.take() {
        // SAFETY: it is what the system gave for a monitor, removed once.
        unsafe { NSEvent::removeMonitor(&watch) };
    }
}
