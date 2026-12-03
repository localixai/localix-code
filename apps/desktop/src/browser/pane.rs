//! The window's glass under what the strip lifts over the pages (macOS): a dialog's card, the
//! search's list, the strip's menus and the Event Center, the address field's suggestions. Each
//! is drawn by a strip's page over the page shown, and stands on the window's own ground laid
//! again under it (the same material and coat, `frame::Glass`), so it is the tone of the window
//! and of the chat's composer, never a grey of its own. The page says where it is and how round
//! (`glass x y w h r [bottom]`); the pane follows it, hidden while nothing is lifted.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use wry::{WebView, WebViewExtMacOS};

use super::capture::{CGPoint, CGRect, CGSize};
use super::frame::Frame;
use super::strip::Under;

/// Put `view` just below the strip, among its siblings: over the pages, under the strip's page.
pub(super) fn below(view: &AnyObject, strip: &WebView) -> Option<()> {
    let strip = strip.webview();
    // SAFETY: an NSView answers its superview, or nil.
    let parent: Option<Retained<AnyObject>> = unsafe { msg_send![&*strip, superview] };
    let parent = parent?;
    // SAFETY: an NSView adds (or moves) a subview below a sibling (NSWindowBelow, -1).
    let _: () =
        unsafe { msg_send![&*parent, addSubview: view, positioned: -1_isize, relativeTo: &*strip] };
    Some(())
}

/// `views` over every page, a page built since included, in this order, the last on top: the
/// strip's open list lies over the page shown, which stays where it is. Views already so are
/// left alone (a view moved is taken out and put back, which a page under the pointer feels), so
/// a layout run again moves nothing. False when they are in no window.
pub(super) fn stack(views: &[&WebView]) -> bool {
    let views: Vec<Retained<_>> = views.iter().map(|view| view.webview()).collect();
    let Some(first) = views.first() else {
        return false;
    };
    // SAFETY: an NSView answers its superview, or nil.
    let parent: Option<Retained<AnyObject>> = unsafe { msg_send![&**first, superview] };
    let Some(parent) = parent else {
        return false;
    };
    // SAFETY: an NSView answers its subviews, an NSArray.
    let subviews: Retained<AnyObject> = unsafe { msg_send![&*parent, subviews] };
    // SAFETY: an NSArray answers how many it holds, an NSUInteger.
    let count: usize = unsafe { msg_send![&*subviews, count] };
    // Where each is now among its siblings (NSNotFound, past any index, for one not there).
    let at: Vec<usize> = (views.iter())
        .map(|view| {
            let view: &AnyObject = view;
            // SAFETY: an NSArray answers the index of the very object, an NSUInteger.
            unsafe { msg_send![&*subviews, indexOfObjectIdenticalTo: view] }
        })
        .collect();
    let in_order = at
        .windows(2)
        .all(|pair| matches!(pair, [low, high] if low < high));
    if in_order && at.last() == Some(&(count.wrapping_sub(1))) {
        return true;
    }
    for view in &views {
        // A sibling added again goes on top (NSWindowAbove, 1, relative to none).
        // SAFETY: an NSView adds (here: moves) a subview to the top of its siblings.
        let _: () = unsafe {
            msg_send![&*parent, addSubview: &**view, positioned: 1_isize, relativeTo: std::ptr::null::<AnyObject>()]
        };
    }
    true
}

/// The window's glass under what the strip lifts over the pages.
pub(super) struct Pane {
    /// Rounded and clipping, so the layers inside take the surface's corners.
    holder: Retained<AnyObject>,
    ground: super::frame::native::Glass,
}

impl Pane {
    /// A pane under `strip`, hidden.
    pub(super) fn under(strip: &WebView) -> Option<Self> {
        // A material, not an NSGlassEffectView: that one's own layout holds the window's size
        // where it is, and the window could no longer be made smaller.
        // SAFETY: `new` on NSView answers a retained view, laid out by its owner.
        let holder: Retained<AnyObject> = unsafe { msg_send![class!(NSView), new] };
        // SAFETY: an NSView takes a BOOL: drawn into a layer, which rounds and clips its corners.
        let _: () = unsafe { msg_send![&*holder, setWantsLayer: Bool::YES] };
        if let Some(layer) = layer(&holder) {
            // SAFETY: a CALayer takes a BOOL.
            let _: () = unsafe { msg_send![&*layer, setMasksToBounds: Bool::YES] };
        }
        let ground = super::frame::native::Glass::inside(&holder);
        // SAFETY: an NSView takes a BOOL.
        let _: () = unsafe { msg_send![&*holder, setHidden: Bool::YES] };
        below(&holder, strip)?;
        Some(Self { holder, ground })
    }

    /// The pane under `under` of the strip (its points, from its top left), just under it and
    /// tinted as `window`'s glass is now (`Frame::tint_now`); hidden for none.
    pub(super) fn place(&self, strip: &WebView, under: Option<Under>, window: &Frame) {
        let Some(Under {
            rect: (x, y, width, height),
            radius,
            bottom,
        }) = under
        else {
            // SAFETY: an NSView takes a BOOL.
            let _: () = unsafe { msg_send![&*self.holder, setHidden: Bool::YES] };
            return;
        };
        let view = strip.webview();
        // SAFETY: an NSView answers its superview, or nil.
        let parent: Option<Retained<AnyObject>> = unsafe { msg_send![&*view, superview] };
        let Some(parent) = parent else {
            return;
        };
        // SAFETY: an NSView answers its bounds, and whether its coordinates run downwards.
        let bounds: CGRect = unsafe { msg_send![&*parent, bounds] };
        // SAFETY: as above.
        let flipped: Bool = unsafe { msg_send![&*parent, isFlipped] };
        let (y, height, width) = (f64::from(y), f64::from(height), f64::from(width));
        let frame = CGRect {
            origin: CGPoint {
                x: f64::from(x),
                y: if flipped.as_bool() {
                    y
                } else {
                    bounds.size.height - y - height
                },
            },
            size: CGSize { width, height },
        };
        // SAFETY: an NSView takes a frame.
        let _: () = unsafe { msg_send![&*self.holder, setFrame: frame] };
        self.ground.fit(width, height);
        self.ground.tint(window.tint_now());
        if let Some(layer) = layer(&self.holder) {
            // SAFETY: a CALayer takes a CGFloat radius, and a CACornerMask (an NSUInteger) of
            // the corners it rounds.
            let _: () = unsafe { msg_send![&*layer, setCornerRadius: f64::from(radius)] };
            // SAFETY: as above.
            let _: () = unsafe { msg_send![&*layer, setMaskedCorners: corners(bottom)] };
        }
        // Over a page built since: just under the strip again.
        let _ = below(&self.holder, strip);
        // SAFETY: an NSView takes a BOOL.
        let _: () = unsafe { msg_send![&*self.holder, setHidden: Bool::NO] };
    }
}

/// The corners a pane rounds (CACornerMask): all four, or the two at its bottom only. A view's
/// layer is not flipped, so its bottom is the side of the least y.
const fn corners(bottom: bool) -> usize {
    /// kCALayerMinXMinYCorner and kCALayerMaxXMinYCorner; the top two are 4 and 8.
    const BOTTOM: usize = 1 | 2;
    const ALL: usize = 1 | 2 | 4 | 8;
    if bottom { BOTTOM } else { ALL }
}

/// A view's layer, once it wants one.
fn layer(view: &AnyObject) -> Option<Retained<AnyObject>> {
    // SAFETY: a view that wants a layer answers it, or nil.
    unsafe { msg_send![view, layer] }
}
