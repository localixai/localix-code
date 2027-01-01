//! What the card is made of round its page: the system's glass or material under it, its round corners and its line.

use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2::{MainThreadMarker, msg_send};
use objc2_app_kit::{
    NSAppearanceCustomization as _, NSColor, NSView, NSVisualEffectBlendingMode,
    NSVisualEffectMaterial, NSVisualEffectState, NSVisualEffectView,
};

use super::Held;

/// How round its corners are.
const CORNER: f64 = 12.0;

/// What the page lies on: the system's glass where there is any, else its material; and whether it has its own shadow.
pub(super) fn ground(main: MainThreadMarker) -> (Retained<NSView>, bool) {
    if let Some(glass) = AnyClass::get(c"NSGlassEffectView") {
        // SAFETY: a view's own `alloc` and `init`; the class is a subclass of NSView, and `cornerRadius` is its own.
        unsafe {
            let made: Allocated<AnyObject> = msg_send![glass, alloc];
            let made: Retained<AnyObject> = msg_send![made, init];
            let _: () = msg_send![&*made, setCornerRadius: CORNER];
            return (Retained::cast_unchecked(made), true);
        }
    }
    let material = NSVisualEffectView::new(main);
    material.setMaterial(NSVisualEffectMaterial::Popover);
    material.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
    material.setState(NSVisualEffectState::Active);
    rounded(&material);
    (Retained::into_super(material), false)
}

/// Nothing of the view is past its round corners.
pub(super) fn rounded(view: &NSView) {
    view.setWantsLayer(true);
    if let Some(layer) = view.layer() {
        layer.setCornerRadius(CORNER);
        layer.setMasksToBounds(true);
    }
}

/// The open card has its ground, its corners, its line and its shadow. The `folded` one has none of them: its page draws the whole of it,
/// on nothing.
pub(super) fn dressed(held: &Held, folded: bool) {
    held.ground.setHidden(folded);
    held.panel.setHasShadow(!folded && !held.shadowed);
    if let Some(layer) = held.cut.layer().filter(|_| folded) {
        layer.setCornerRadius(0.0);
        layer.setBorderWidth(0.0);
    } else {
        rounded(&held.cut);
        lined(held);
    }
}

/// What was pressed of the folded card is black, and stays so till the page has drawn what comes in its place.
pub(super) fn black(held: &Held, is: bool) {
    if let Some(layer) = held.cut.layer() {
        let black = NSColor::blackColor().CGColor();
        layer.setBackgroundColor(is.then_some(&*black));
    }
}

/// The line round the card, in the colour the system has for one between two of its own surfaces.
fn lined(held: &Held) {
    let line = RcBlock::new(|| {
        if let Some(layer) = held.cut.layer() {
            layer.setBorderWidth(1.0);
            layer.setBorderColor(Some(&NSColor::separatorColor().CGColor()));
        }
    });
    let looks = held.panel.effectiveAppearance();
    looks.performAsCurrentDrawingAppearance(&line);
}
