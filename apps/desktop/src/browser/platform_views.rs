//! Native WebView rendering, parenting and layout; the platform facade exposes the common surface.

/// A page keeps drawing while covered: WebKit's occlusion detection is off for its WebView.
/// Whether it is: the switch is private, and a later WebKit may not have it.
#[cfg(target_os = "macos")]
pub(in super::super) fn keep_tab_rendering(webview: &wry::WebView) -> bool {
    use objc2::runtime::Bool;
    use objc2::{msg_send, sel};
    use wry::WebViewExtMacOS;
    let view = webview.webview();
    let switch = sel!(_setWindowOcclusionDetectionEnabled:);
    // SAFETY: the WKWebView is a live NSObject; `respondsToSelector:` takes a selector and
    // answers a BOOL.
    let available: bool = unsafe { msg_send![&*view, respondsToSelector: switch] };
    if available {
        // SAFETY: the view answers this private selector (checked just above); it takes a BOOL.
        let _: () = unsafe { msg_send![&*view, _setWindowOcclusionDetectionEnabled: Bool::NO] };
    }
    // WebKit decides whether the page is shown when the view joins its window, with the switch
    // still on: a window that opened unseen (the screen asleep, another Space) stayed hidden,
    // its animation frames stopped. Hidden and shown again, it looks once more.
    // SAFETY: an NSView takes a BOOL `hidden`.
    let _: () = unsafe { msg_send![&*view, setHidden: Bool::YES] };
    // SAFETY: as above.
    let _: () = unsafe { msg_send![&*view, setHidden: Bool::NO] };
    available
}

#[cfg(not(target_os = "macos"))]
pub(in super::super) fn keep_tab_rendering(_webview: &wry::WebView) -> bool {
    false
}

/// Whether `webview` holds its window's keys: the view, or one inside it, is that window's
/// first responder. They reach it while the window is the key one (`Frame::is_key`).
#[cfg(target_os = "macos")]
pub(in super::super) fn has_keys(webview: &wry::WebView) -> bool {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send};
    use wry::WebViewExtMacOS;
    let view = webview.webview();
    // SAFETY: an NSView answers its window, or nil.
    let window: Option<Retained<AnyObject>> = unsafe { msg_send![&*view, window] };
    let Some(window) = window else {
        return false;
    };
    // SAFETY: an NSWindow answers its first responder, an NSResponder or nil.
    let responder: Option<Retained<AnyObject>> = unsafe { msg_send![&*window, firstResponder] };
    let Some(responder) = responder else {
        return false;
    };
    // SAFETY: every NSObject answers `isKindOfClass:` with a BOOL.
    let a_view: Bool = unsafe { msg_send![&*responder, isKindOfClass: class!(NSView)] };
    // SAFETY: an NSView (checked just above) answers `isDescendantOf:` another view, a BOOL.
    a_view.as_bool() && unsafe { msg_send![&*responder, isDescendantOf: &*view] }
}

/// GTK's: the view is its window's focus widget. The window has the focus (`Frame::is_key`).
#[cfg(not(target_os = "macos"))]
pub(in super::super) fn has_keys(webview: &wry::WebView) -> bool {
    use gtk::prelude::WidgetExt;
    use wry::WebViewExtUnix;
    webview.webview().is_focus()
}

/// `webview`, one of the app's own pages, in the system's appearance: WebKit then gives its
/// pages the person's accent (`-apple-system-control-accent`), the system's selection, link and
/// focus ring colours, and follows the view's light or dark, where otherwise it answers fixed
/// values so a site cannot read them. The switch is private, as the system's own web interfaces
/// use it; a WebKit without it keeps the fixed values. Never for a site's page.
#[cfg(target_os = "macos")]
pub(in super::super) fn system_appearance(webview: &wry::WebView) {
    use objc2::msg_send;
    use objc2::runtime::{AnyObject, Bool};
    use wry::WebViewExtMacOS;
    let view = webview.webview();
    let object: &AnyObject = &view;
    let selector = objc2::sel!(_setUseSystemAppearance:);
    // SAFETY: `respondsToSelector:` takes a selector and answers a BOOL.
    let takes: Bool = unsafe { msg_send![object, respondsToSelector: selector] };
    if takes.as_bool() {
        // SAFETY: the WKWebView answers this private selector (checked just above); a BOOL.
        let _: () = unsafe { msg_send![object, _setUseSystemAppearance: Bool::YES] };
    }
}

#[cfg(not(target_os = "macos"))]
pub(in super::super) fn system_appearance(_webview: &wry::WebView) {}

/// How a view follows its window while the person drags the window's edge. (A GTK box lays its
/// views out itself.)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Follow {
    /// A tab's view: as wide and as tall as the window, under the strip.
    #[cfg(not(target_os = "linux"))]
    Fill,
    /// The strip: as wide as the window, its height kept, held to the window's top.
    Top,
    /// The side: its width kept, as tall as the window under the strip, held to its left.
    Side,
    /// The status bar: as wide as the window, its height kept, held to the window's bottom.
    Bottom,
    /// A view the next layout places (a divider between panes one above the other): nothing
    /// kept as the window resizes.
    Still,
}

/// `native` clear, or seen again: the window a carried tab is in, over another window's list.
#[cfg(target_os = "macos")]
pub(in super::super) fn clear(native: &tao::window::Window, clear: bool) {
    use objc2::msg_send;
    let alpha: f64 = if clear { 0.0 } else { 1.0 };
    // SAFETY: an NSWindow takes a CGFloat.
    let _: () = unsafe { msg_send![super::super::appkit::native(native), setAlphaValue: alpha] };
}

#[cfg(not(target_os = "macos"))]
pub(in super::super) fn clear(_native: &tao::window::Window, _clear: bool) {}

/// `native` over the app's other windows, without taking the keys.
#[cfg(target_os = "macos")]
pub(in super::super) fn to_front(native: &tao::window::Window) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    let none: *const AnyObject = std::ptr::null();
    // SAFETY: an NSWindow's `orderFront:` takes a sender, which may be nil.
    let _: () = unsafe { msg_send![super::super::appkit::native(native), orderFront: none] };
}

#[cfg(not(target_os = "macos"))]
pub(in super::super) fn to_front(native: &tao::window::Window) {
    native.set_visible(true);
}

/// Move `webview` into `native`'s content, as it is: a tab's page or panel going to another
/// window goes on (no reload, its program running), and lays out as that window's children do.
#[cfg(target_os = "macos")]
pub(in super::super) fn reparent(webview: &wry::WebView, native: &tao::window::Window) {
    use tao::platform::macos::WindowExtMacOS;
    use wry::WebViewExtMacOS;
    if let Err(why) = webview.reparent(native.ns_window().cast()) {
        log::warn!("a tab's view could not move to its window: {why}");
    }
}

/// Move `webview` into `native`'s box (GTK), as it is.
#[cfg(target_os = "linux")]
pub(in super::super) fn reparent(webview: &wry::WebView, native: &tao::window::Window) {
    use tao::platform::unix::WindowExtUnix;
    use wry::WebViewExtUnix;
    if let Some(vbox) = native.default_vbox()
        && let Err(why) = webview.reparent(vbox)
    {
        log::warn!("a tab's view could not move to its window: {why}");
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(in super::super) fn reparent(_webview: &wry::WebView, _native: &tao::window::Window) {}

/// AppKit resizes `webview` with its window in the same pass as the window itself: the window's
/// own resize event comes after the frame is drawn, and a view laid out only then leaves the
/// new part of the window empty for a frame. The layout that event brings corrects the rest.
#[cfg(target_os = "macos")]
pub(in super::super) fn follow(webview: &wry::WebView, follow: Follow) {
    use crate::browser::appkit::masks::{
        HEIGHT_SIZABLE, MAX_Y_MARGIN, MIN_Y_MARGIN, WIDTH_SIZABLE,
    };
    use objc2::msg_send;
    use wry::WebViewExtMacOS;
    let view = webview.webview();
    let mask = match follow {
        Follow::Fill => filling(&view),
        Follow::Top => WIDTH_SIZABLE | MIN_Y_MARGIN,
        Follow::Side => HEIGHT_SIZABLE,
        Follow::Bottom => WIDTH_SIZABLE | MAX_Y_MARGIN,
        Follow::Still => 0,
    };
    // SAFETY: an NSView answers its NSAutoresizingMaskOptions (an NSUInteger).
    let now: usize = unsafe { msg_send![&*view, autoresizingMask] };
    // Every layout says it again: one already following so is left alone.
    if now != mask {
        // SAFETY: an NSView takes an NSAutoresizingMaskOptions (an NSUInteger).
        let _: () = unsafe { msg_send![&*view, setAutoresizingMask: mask] };
    }
}

/// How a view that fills its part of the window (a page's or a terminal's, `Follow::Fill`)
/// follows the window's edge as it is dragged, before the layout that the resize brings: held to
/// the window's top and left, it grows along the window's right and bottom edges where it lies
/// on them, and elsewhere keeps its size. A tab alone grows with the window both ways; a pane of
/// a split never lies over the pane beside it, and the layout shares the change out after.
#[cfg(target_os = "macos")]
pub(in super::super) fn filling(view: &objc2::runtime::AnyObject) -> usize {
    use crate::browser::appkit::masks::{
        HEIGHT_SIZABLE, MAX_Y_MARGIN, MIN_Y_MARGIN, WIDTH_SIZABLE,
    };
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_core_foundation::CGRect;
    // SAFETY: an NSView answers its superview, or nil.
    let parent: Option<Retained<AnyObject>> = unsafe { msg_send![view, superview] };
    let Some(parent) = parent else {
        return WIDTH_SIZABLE | HEIGHT_SIZABLE;
    };
    // SAFETY: an NSView answers its frame, a CGRect.
    let frame: CGRect = unsafe { msg_send![view, frame] };
    // SAFETY: and its bounds, a CGRect.
    let bounds: CGRect = unsafe { msg_send![&*parent, bounds] };
    // SAFETY: and whether it counts from the top, a BOOL.
    let flipped: bool = unsafe { msg_send![&*parent, isFlipped] };
    let near = |a: f64, b: f64| (a - b).abs() < 0.5;
    let right = near(frame.origin.x + frame.size.width, bounds.size.width);
    let bottom = match flipped {
        true => near(frame.origin.y + frame.size.height, bounds.size.height),
        false => near(frame.origin.y, 0.0),
    };
    // Held to the top: the margin under it is the one that changes.
    let under = if flipped { MAX_Y_MARGIN } else { MIN_Y_MARGIN };
    let across = if right { WIDTH_SIZABLE } else { 0 };
    across | if bottom { HEIGHT_SIZABLE } else { under }
}

/// GTK owns its children's layout; elsewhere there is no native autoresizing mask to set.
#[cfg(not(target_os = "macos"))]
pub(in super::super) fn follow(_webview: &wry::WebView, _follow: Follow) {}

/// The glass under the strip's open list, and the strip over every page (pane.rs).
#[cfg(target_os = "macos")]
pub(in super::super) use super::super::pane::{Pane, stack};

/// Whether the strip and its lists lie over the pages (AppKit), or the pages stand aside for
/// an open list.
pub(in super::super) const OVER_PAGES: bool = cfg!(target_os = "macos");

/// Elsewhere the strip cannot be put over the pages: they stand aside while a list is open.
#[cfg(not(target_os = "macos"))]
pub(in super::super) fn stack(_views: &[&wry::WebView]) -> bool {
    false
}

/// Elsewhere the list draws its own ground.
#[cfg(not(target_os = "macos"))]
pub(in super::super) struct Pane;

#[cfg(not(target_os = "macos"))]
#[expect(
    clippy::unused_self,
    reason = "the macOS glass's methods, with nothing to keep"
)]
impl Pane {
    pub(in super::super) fn under(_strip: &wry::WebView) -> Option<Self> {
        None
    }

    pub(in super::super) fn place(
        &self,
        _strip: &wry::WebView,
        _under: Option<super::super::strip::Under>,
        _frame: &super::super::frame::Frame,
    ) {
    }
}
