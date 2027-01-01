//! The app the card stands over, and when the person has left it. As its own app comes in front, that app itself says what becomes of the card (`apps::follow_front`).

use std::cell::{Cell, RefCell};
use std::ptr::NonNull;

use block2::RcBlock;
use localix_steady::steady;
use objc2::DefinedClass as _;
use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{NSWorkspace, NSWorkspaceDidActivateApplicationNotification};
use objc2_foundation::NSNotification;

use super::{HAS, Keys, Told, with};

thread_local! {
    /// The app it stands over, by its process.
    static UNDER: Cell<i32> = const { Cell::new(0) };
    /// What hears that another app has come to the front.
    static FRONT: RefCell<Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>> = const { RefCell::new(None) };
}

/// The process of the app in front; 0, there is none.
pub(super) fn in_front() -> i32 {
    (NSWorkspace::sharedWorkspace().frontmostApplication()).map_or(0, |app| app.processIdentifier())
}

/// The system has a question in front, which is no app: it may be the card's page that it asks for.
fn is_asked() -> bool {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    front.as_deref().is_some_and(crate::apps::only_asks)
}

/// It stands over the app in front from now on.
pub(super) fn stands() {
    if !is_asked() {
        UNDER.set(in_front());
    }
}

/// Whether the card, shown as `now` after it was as `last`, stands over whatever is in front by now: as it opens.
pub(super) fn anew(last: Keys, now: Keys, seen: bool) -> bool {
    !now.folded() && (last.folded() || !seen)
}

/// Whether the person has left the app under a card shown as `has`: another is in front (`other`).
fn is_away(has: Keys, other: bool) -> bool {
    other && !has.folded()
}

/// Hears of each app that comes to the front, until the card is gone.
pub(super) fn follow_front() {
    let heard = RcBlock::new(|_: NonNull<NSNotification>| {
        steady(|| {
            with(|held| {
                let other = !is_asked() && !crate::apps::is_front() && in_front() != UNDER.get();
                if held.panel.isVisible() && is_away(HAS.get(), other) {
                    (held.panel.ivars())(Told::Away);
                }
            });
        });
    });
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: AppKit's static name; the block is held by what is given back, and told on the main thread, where the
    // system posts it.
    let token = unsafe {
        center.addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceDidActivateApplicationNotification),
            None,
            None,
            &heard,
        )
    };
    FRONT.set(Some(token));
}

pub(super) fn gone() {
    if let Some(token) = FRONT.take() {
        // SAFETY: it is what the center gave for the block, removed once.
        unsafe {
            let center = NSWorkspace::sharedWorkspace().notificationCenter();
            center.removeObserver(token.as_ref());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_open_card_is_left_as_another_app_comes_in_front() {
        for has in [Keys::Taken, Keys::Left] {
            assert!(is_away(has, true));
            assert!(!is_away(has, false), "the same app, once more");
        }
        for has in [Keys::Never, Keys::Quiet] {
            assert!(!is_away(has, true), "folded, it is over every app");
        }
    }

    #[test]
    fn it_stands_over_what_is_in_front_as_it_opens() {
        assert!(anew(Keys::Quiet, Keys::Taken, true));
        assert!(anew(Keys::Never, Keys::Left, true));
        assert!(anew(Keys::Left, Keys::Taken, false), "it was out of sight");
        // An answer that grows moves nothing under it.
        assert!(!anew(Keys::Taken, Keys::Left, true));
        assert!(!anew(Keys::Taken, Keys::Quiet, true));
    }
}
