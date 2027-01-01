//! A film, a game or a talk that has the whole screen is let be: the folded card with nothing to say is not seen over it.
//! One that is open, or in which something goes on, is.

use std::cell::RefCell;
use std::ptr::NonNull;

use block2::RcBlock;
use localix_steady::steady;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{NSPanel, NSScreen, NSWorkspace, NSWorkspaceActiveSpaceDidChangeNotification};
use objc2_core_foundation::{CFDictionary, CFNumber, CFString, CFType, CGPoint, CGRect};
use objc2_core_graphics::{
    CGRectMakeWithDictionaryRepresentation, CGWindowListCopyWindowInfo, CGWindowListOption,
    kCGNullWindowID, kCGWindowBounds, kCGWindowLayer, kCGWindowOwnerPID,
};
use objc2_foundation::{NSNotification, NSRect};

use super::{Frame, HAS, Keys, with};

thread_local! {
    /// What hears that another space is shown: a full screen is one of its own.
    static SPACE: RefCell<Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>> = const { RefCell::new(None) };
}

/// A window on the screen as the system lists it: its layer, its app's process and its place, from the top left of the
/// first screen.
struct Shown {
    layer: i64,
    app: i64,
    at: CGRect,
}

/// Every window that is on a screen now, the system's own too.
fn shown() -> Vec<Shown> {
    let Some(all) =
        CGWindowListCopyWindowInfo(CGWindowListOption::OptionOnScreenOnly, kCGNullWindowID)
    else {
        return Vec::new();
    };
    // SAFETY: the call is documented to give an array of dictionaries whose keys are strings.
    let all = unsafe { all.cast_unchecked::<CFDictionary<CFString, CFType>>() };
    all.iter().filter_map(|one| read(&one)).collect()
}

fn read(one: &CFDictionary<CFString, CFType>) -> Option<Shown> {
    let number = |key: &CFString| one.get(key)?.downcast_ref::<CFNumber>()?.as_i64();
    // SAFETY: Core Graphics' static keys.
    let (layer, app, bounds) = unsafe { (kCGWindowLayer, kCGWindowOwnerPID, kCGWindowBounds) };
    let bounds = one.get(bounds)?;
    let bounds = bounds.downcast_ref::<CFDictionary>()?;
    let mut at = CGRect::ZERO;
    // SAFETY: the rectangle is written into a place of its own, and only where the dictionary holds one.
    let is = unsafe { CGRectMakeWithDictionaryRepresentation(Some(bounds), &raw mut at) };
    is.then_some(Shown {
        layer: number(layer)?,
        app: number(app)?,
        at,
    })
}

/// The layer of the menu bar, which a full screen has none of.
const MENU_BAR: i64 = 24;

/// The apps with a window on the screen, by their processes, from the front to the back.
pub(crate) fn in_order() -> Vec<i64> {
    let apps = shown().into_iter().filter(|one| one.layer == 0);
    apps.map(|one| one.app).collect()
}

/// Where the first window of that app stands, by its process; none, it has none on a screen.
pub(crate) fn window_of(app: i32) -> Option<Frame> {
    let mut shown = shown().into_iter();
    let CGRect { origin, size } =
        (shown.find(|one| one.layer == 0 && one.app == i64::from(app)))?.at;
    Some(Frame {
        x: origin.x,
        y: origin.y,
        width: size.width,
        height: size.height,
    })
}

/// Whether an app has the whole of `screen`: there is no menu bar over it, and a window of the app in front is as wide and
/// reaches its foot. Where the screen has a camera in its edge the window begins under that. The system tells nobody
/// but the app itself.
fn has_whole(screen: CGRect, front: i64, all: &[Shown]) -> bool {
    let near = |one: f64, other: f64| (one - other).abs() < 1.0;
    let foot = |of: CGRect| of.origin.y + of.size.height;
    let wide =
        |at: CGRect| near(at.origin.x, screen.origin.x) && near(at.size.width, screen.size.width);
    let bar = |one: &Shown| {
        one.layer == MENU_BAR && wide(one.at) && near(one.at.origin.y, screen.origin.y)
    };
    !all.iter().any(bar)
        && all.iter().any(|one| {
            one.layer == 0 && one.app == front && wide(one.at) && near(foot(one.at), foot(screen))
        })
}

/// Whether the app in front has the whole of this screen, by the windows that are `shown`.
fn is_whole(screen: &NSScreen, shown: &[Shown]) -> bool {
    let NSRect { origin, size } = screen.frame();
    let top = super::place::top() - origin.y - size.height;
    let at = CGRect::new(CGPoint::new(origin.x, top), size);
    has_whole(at, i64::from(super::under::in_front()), shown)
}

/// Whether the app in front has the whole of a screen, whichever. On the main thread.
#[must_use]
pub fn is_full() -> bool {
    let shown = shown();
    MainThreadMarker::new().is_some_and(|main| {
        let mut screens = NSScreen::screens(main).into_iter();
        screens.any(|screen| is_whole(&screen, &shown))
    })
}

/// Whether the card has nothing to say to who looks at a full screen.
pub(super) fn is_unwanted(panel: &NSPanel) -> bool {
    HAS.get() == Keys::Quiet && (panel.screen()).is_some_and(|screen| is_whole(&screen, &shown()))
}

/// Has the card seen, or not, by what is in front. On a long way it comes and goes by that.
pub(super) fn minds(panel: &NSPanel) {
    if super::glides::is_on() {
        return;
    }
    let unseen = is_unwanted(panel);
    // Clear, it lets every press through, as its margins always do; told to, it would keep those of the margins after.
    panel.setAlphaValue(if unseen { 0.0 } else { 1.0 });
}

/// Minds each space that is shown, until the card is gone.
pub(super) fn watch() {
    let heard = RcBlock::new(|_: NonNull<NSNotification>| {
        steady(|| with(|held| minds(&held.panel)));
    });
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: AppKit's static name; the block is held by what is given back, and told on the main thread, where the
    // system posts it.
    let token = unsafe {
        center.addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceActiveSpaceDidChangeNotification),
            None,
            None,
            &heard,
        )
    };
    SPACE.set(Some(token));
}

pub(super) fn gone() {
    if let Some(token) = SPACE.take() {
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
    use objc2_core_foundation::CGSize;

    fn at(layer: i64, app: i64, y: f64, height: f64) -> Shown {
        let at = CGRect::new(CGPoint::new(0.0, y), CGSize::new(1512.0, height));
        Shown { layer, app, at }
    }

    #[test]
    fn an_app_has_the_whole_screen_where_no_menu_bar_is() {
        let screen = CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(1512.0, 982.0));
        let bar = || at(MENU_BAR, 1, 0.0, 30.0);
        assert!(has_whole(screen, 7, &[at(0, 7, 0.0, 982.0)]));
        // Under the camera of a laptop's screen.
        assert!(has_whole(screen, 7, &[at(0, 7, 38.0, 944.0)]));
        assert!(!has_whole(screen, 7, &[at(0, 7, 0.0, 982.0), bar()]));
        // The bar hides itself, and the window is an ordinary one over the Dock.
        assert!(!has_whole(screen, 7, &[at(0, 7, 0.0, 902.0)]));
        assert!(!has_whole(screen, 7, &[at(0, 8, 0.0, 982.0)]));
    }
}
