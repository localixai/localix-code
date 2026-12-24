//! One web view at a time hears the pointer move. A page's view lies over the app's own, and WebKit
//! follows the pointer over each view whatever lies on it, so both would set the cursor for the same
//! place: the page's hand and the arrow of the app under it, by turns. Here, before a move reaches
//! the views, the one the pointer is on hears it and the rest do not. The one just left hears one
//! move more, so nothing in it stays as pointed at. WebKit's switch for it is outside its public
//! interface, so it is asked for as the app runs: where a system lacks it, nothing changes.

use std::cell::{Cell, OnceCell};
use std::ptr::NonNull;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{ClassType, MainThreadMarker, msg_send, sel};
use objc2_app_kit::{NSEvent, NSEventMask, NSView};
use objc2_web_kit::WKWebView;

use super::slot::PageSlot;

thread_local! {
    /// The app's one watch on its pointer, kept for as long as the app runs.
    static WATCH: OnceCell<Option<Retained<AnyObject>>> = const { OnceCell::new() };
    /// The view that heard the last move, by its address alone.
    static LAST: Cell<usize> = const { Cell::new(0) };
}

/// Whether this system's web views can be told not to follow the pointer.
fn offered() -> bool {
    WKWebView::class().responds_to(sel!(_setIgnoresMouseMoveEvents:))
}

/// Has `web` follow the pointer, or not; only where `offered`.
fn follow(web: &WKWebView, follows: bool) {
    // SAFETY: the view's class answers the selector, checked by `offered` before any call; it takes
    // one BOOL and returns nothing.
    unsafe { msg_send![web, _setIgnoresMouseMoveEvents: !follows] }
}

/// The web views of `slot`: the page's, and its small window's over it.
fn webs_in(slot: &NSView) -> Vec<Retained<WKWebView>> {
    let views = slot.subviews();
    (0..views.count())
        .filter_map(|at| views.objectAtIndex(at).downcast::<WKWebView>().ok())
        .collect()
}

/// The pointer moved: the view it is on hears it.
fn moved(event: &NSEvent) {
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    let Some(content) = event.window(main).and_then(|window| window.contentView()) else {
        return;
    };
    let point = content.convertPoint_fromView(event.locationInWindow(), None);
    let views = content.subviews();
    let mut app = Vec::new();
    let mut pages = Vec::new();
    let mut on_page = false;
    for view in (0..views.count()).map(|at| views.objectAtIndex(at)) {
        match view.downcast::<PageSlot>() {
            Ok(slot) => {
                let on = slot.hitTest(point).is_some();
                on_page |= on;
                pages.extend(webs_in(&slot).into_iter().map(|web| (web, on)));
            }
            Err(view) => app.extend(view.downcast::<WKWebView>().ok()),
        }
    }
    let all = app.into_iter().map(|web| (web, !on_page)).chain(pages);
    let all: Vec<_> = all.collect();
    let now = all
        .iter()
        .find(|(_, on)| *on)
        .map_or(0, |(web, _)| Retained::as_ptr(web) as usize);
    let stays = LAST.replace(now) == now;
    for (web, on) in &all {
        if *on {
            follow(web, true);
        } else if stays {
            follow(web, false);
        }
    }
}

/// Watches the pointer from now on; once for the app.
pub(super) fn watch() {
    WATCH.with(|kept| {
        kept.get_or_init(|| {
            if !offered() {
                return None;
            }
            let heard = RcBlock::new(|event: NonNull<NSEvent>| -> *mut NSEvent {
                // SAFETY: AppKit hands the monitor a live event for the call.
                moved(unsafe { event.as_ref() });
                event.as_ptr()
            });
            // SAFETY: the handler returns the event it was handed, as it is.
            unsafe {
                NSEvent::addLocalMonitorForEventsMatchingMask_handler(
                    NSEventMask::MouseMoved,
                    &heard,
                )
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::offered;

    #[test]
    fn this_macs_web_views_can_be_told_not_to_follow_the_pointer() {
        assert!(
            offered(),
            "WebKit here lacks the switch that keeps two views from setting one cursor"
        );
    }
}
