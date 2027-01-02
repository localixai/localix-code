//! How often the card's page is drawn. WebKit holds every page near 60 frames a second, whatever the screen can do, and the shelf beside
//! the system's own menus and Dock is then seen to move in steps on a screen of 120. WebKit has a switch for it, which it names
//! itself but does not promise: so it is looked up by its name each time, and where it is not there the page is drawn as any other.

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, NSObjectProtocol as _};
use objc2::{msg_send, sel};
use objc2_app_kit::NSView;
use objc2_foundation::{NSArray, NSString};
use objc2_web_kit::WKWebView;

const SWITCH: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";

/// The page in `page` is drawn as often as the screen it is on is.
pub(super) fn follows_screen(page: &NSView) {
    let web = super::first(page).and_then(|web| web.downcast::<WKWebView>().ok());
    let (Some(web), Some(class)) = (web, AnyClass::get(c"WKPreferences")) else {
        return;
    };
    // SAFETY: read on the main thread, where the view is.
    let preferences = unsafe { web.configuration().preferences() };
    let has = class.metaclass().responds_to(sel!(_features))
        && preferences.respondsToSelector(sel!(_setEnabled:forFeature:));
    if !has {
        return;
    }
    // SAFETY: both are there, by the question above: the first gives an array of features, each with its `key`, and the second takes
    // one of those with a BOOL.
    unsafe {
        let all: Option<Retained<NSArray<AnyObject>>> = msg_send![class, _features];
        for feature in all.iter().flat_map(|all| all.iter()) {
            let key: Option<Retained<NSString>> = msg_send![&*feature, key];
            if key.is_some_and(|key| key.to_string() == SWITCH) {
                let _: () = msg_send![&*preferences, _setEnabled: false, forFeature: &*feature];
            }
        }
    }
}
