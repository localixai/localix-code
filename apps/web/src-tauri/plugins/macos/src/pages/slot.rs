//! The view a page's WebKit view stands in, with openings the ui draws in (TERM-173). A native
//! view lies over all the app's own web view draws, so a note at its element, a menu or a dialog
//! would be under the page: here the page is cut where they are. The cuts are a mask on the slot's
//! layer, and a press inside one is not the page's (`hitTest:`), so it reaches the app's web view
//! under it. While something waits for its answer (a menu, a dialog) no press anywhere is the
//! page's: one beside it closes it, as anywhere in the window; under a dialog the page is dimmed.

use std::cell::{Cell, RefCell};
use std::ptr;

use objc2::rc::Retained;
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::NSView;
use objc2_core_foundation::{CFRetained, CGPoint, CGRect};
use objc2_core_graphics::CGPath;
use objc2_quartz_core::CAShapeLayer;

use super::{Frame, rect};

/// A rounded rectangle of the window's content view, left to the ui.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cut {
    /// Where, as the slot's own frame is given.
    pub frame: Frame,
    /// Its corners' radius, in points.
    pub radius: f64,
}

/// What the ui has over a page.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Over {
    /// The openings it draws in.
    pub cuts: Vec<Cut>,
    /// Every press is the ui's.
    pub still: bool,
    /// The page is dimmed.
    pub dim: bool,
}

/// How much of a dimmed page is seen.
const DIMMED: f64 = 0.4;

/// The slot's own state: what the ui has over it.
#[derive(Default)]
pub(super) struct Ivars {
    cuts: RefCell<Vec<Cut>>,
    still: Cell<bool>,
}

define_class!(
    // SAFETY: NSView may be subclassed, `hitTest:` is a method made to be overridden, and
    // `PageSlot` implements no `Drop`.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "LocalixCodePageSlot"]
    #[ivars = Ivars]
    pub(super) struct PageSlot;

    impl PageSlot {
        /// `point` is in the superview's coordinates, as the cuts are.
        #[unsafe(method_id(hitTest:))]
        fn hit_test(&self, point: CGPoint) -> Option<Retained<NSView>> {
            self.pressed(point)
        }
    }
);

/// Whether `point` is inside `frame`.
fn holds(frame: Frame, point: CGPoint) -> bool {
    (frame.x..frame.x + frame.width).contains(&point.x)
        && (frame.y..frame.y + frame.height).contains(&point.y)
}

/// A path of `hole` with its corners' radius, never more than half a side, which a path refuses.
fn rounded(hole: CGRect, radius: f64) -> CFRetained<CGPath> {
    let radius = radius
        .min(hole.size.width / 2.0)
        .min(hole.size.height / 2.0)
        .max(0.0);
    // SAFETY: no transform (null), and a rectangle of finite numbers.
    unsafe { CGPath::with_rounded_rect(hole, radius, radius, ptr::null()) }
}

impl PageSlot {
    /// A slot of no size, with nothing over it.
    pub(super) fn new(main: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(Ivars::default());
        let nothing = CGRect::default();
        // SAFETY: the superclass's designated initializer, on the main thread.
        unsafe { msg_send![super(this), initWithFrame: nothing] }
    }

    /// What a press at `point` is on: nothing of the page's inside a cut, or while it is still.
    fn pressed(&self, point: CGPoint) -> Option<Retained<NSView>> {
        let own = self.ivars();
        if own.still.get() || own.cuts.borrow().iter().any(|cut| holds(cut.frame, point)) {
            return None;
        }
        // SAFETY: the superclass's own method, with its own argument.
        unsafe { msg_send![super(self), hitTest: point] }
    }

    /// Leaves the ui what it has over the page; again after the slot's own frame changed. True
    /// when it has more there than before, and so the keys.
    pub(super) fn leave(&self, over: &Over) -> bool {
        let own = self.ivars();
        let more = over.cuts.len() > own.cuts.borrow().len();
        own.cuts.borrow_mut().clone_from(&over.cuts);
        own.still.set(over.still);
        self.setAlphaValue(if over.dim { DIMMED } else { 1.0 });
        self.setWantsLayer(true);
        let Some(layer) = self.layer() else {
            return more;
        };
        if over.cuts.is_empty() {
            // SAFETY: taking a mask away needs no other object.
            unsafe { layer.setMask(None) };
            return more;
        }
        // SAFETY: a property read of the slot, on the main thread.
        let above = unsafe { self.superview() };
        // SAFETY: no transform (null), and a rectangle of finite numbers.
        let whole = unsafe { CGPath::with_rect(self.bounds(), ptr::null()) };
        // One after another, so cuts that meet are one opening.
        let left = over.cuts.iter().try_fold(whole, |left, cut| {
            let hole = self.convertRect_fromView(rect(cut.frame), above.as_deref());
            let hole = rounded(hole, cut.radius);
            CGPath::new_copy_by_subtracting_path(Some(&left), Some(&hole), false)
        });
        let mask = CAShapeLayer::new();
        mask.setPath(left.as_deref());
        // SAFETY: a mask made here that no other layer has.
        unsafe { layer.setMask(Some(&mask)) };
        more
    }
}

#[cfg(test)]
mod tests {
    use super::{Frame, holds};
    use objc2_core_foundation::CGPoint;

    #[test]
    fn a_press_in_the_cut_is_the_uis_and_one_beside_it_the_pages() {
        let frame = Frame {
            x: 100.0,
            y: 50.0,
            width: 200.0,
            height: 40.0,
        };
        assert!(holds(frame, CGPoint { x: 100.0, y: 50.0 }));
        assert!(holds(frame, CGPoint { x: 299.0, y: 89.0 }));
        assert!(!holds(frame, CGPoint { x: 300.0, y: 60.0 }));
        assert!(!holds(frame, CGPoint { x: 150.0, y: 90.0 }));
    }
}
