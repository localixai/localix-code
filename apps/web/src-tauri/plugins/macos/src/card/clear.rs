//! The card comes and goes clear, and by nothing else: what moves in it is its page's. It comes once the page is drawn, for out of sight that
//! draws nothing, and what stood there as it went would be seen again for a moment.

use std::cell::Cell;
use std::ptr::NonNull;
use std::time::Duration;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSAnimatablePropertyContainer as _, NSAnimationContext, NSPanel, NSView};

use super::Panel;
use crate::pages::after;

const COMES: Duration = Duration::from_millis(120);
/// The app waits a little longer for it (`src/spot/sight.rs`).
const GOES: Duration = Duration::from_millis(180);

/// Which way it is on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Way {
    #[default]
    None,
    Comes,
    Goes,
}

thread_local! {
    static ON: Cell<Way> = const { Cell::new(Way::None) };
    /// The number of the last one, by which the end of an earlier one is told from it.
    static TIMES: Cell<u64> = const { Cell::new(0) };
}

fn begins(way: Way) -> u64 {
    ON.set(way);
    TIMES.set(TIMES.get() + 1);
    TIMES.get()
}

/// Whether how clear the card is, is its way's to say.
pub(super) fn is_on() -> bool {
    ON.get() != Way::None
}

/// It is going, or has gone, and is nobody's to press.
pub(super) fn is_going() -> bool {
    ON.get() == Way::Goes
}

/// It is seen as soon as its page is drawn where it stands now.
pub(super) fn comes(panel: &Retained<Panel>, page: &NSView) {
    let time = begins(Way::Comes);
    to(panel, 0.0, Duration::ZERO);
    let panel = panel.clone();
    super::drawn::once(page, move || {
        if TIMES.get() == time {
            ON.set(Way::None);
            let seen = if super::full::is_unwanted(&panel) {
                0.0
            } else {
                1.0
            };
            to(&panel, seen, COMES);
        }
    });
}

/// It fades where it is, and stays unseen until it comes again; `then` once it is, but not where it was called back meanwhile.
pub(super) fn goes(panel: &NSPanel, then: impl FnOnce() + 'static) {
    let time = begins(Way::Goes);
    panel.setIgnoresMouseEvents(true);
    to(panel, 0.0, GOES);
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    // By the clock: the system ends no animation while the screen sleeps.
    after(main, GOES, move || {
        if TIMES.get() == time {
            then();
        }
    });
}

/// Out of sight it is on no way any more.
pub(super) fn ends(panel: &NSPanel) {
    begins(Way::None);
    to(panel, 1.0, Duration::ZERO);
}

fn to(panel: &NSPanel, clear: f64, takes: Duration) {
    let changes = RcBlock::new(|context: NonNull<NSAnimationContext>| {
        // SAFETY: the system hands the block its own context, alive while the block runs.
        unsafe { context.as_ref() }.setDuration(takes.as_secs_f64());
        panel.animator().setAlphaValue(clear);
    });
    // One begun on the way of another takes its place, in no time as well.
    NSAnimationContext::runAnimationGroup(&changes);
    if takes.is_zero() {
        panel.setAlphaValue(clear);
    }
}
