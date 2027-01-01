//! The long ways of the card: out of the chat it belongs to into its corner of the screen, and home to that chat, where it is
//! gone. It is one motion each, fast first and slow at the end, and one begun anew on its way goes on from where it is. With
//! Reduce Motion it goes nowhere, and only comes and goes clear.

use std::cell::Cell;
use std::ptr::NonNull;
use std::time::Instant;

use block2::RcBlock;
use localix_steady::steady;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_app_kit::{
    NSAnimatablePropertyContainer as _, NSAnimationContext, NSPanel, NSView, NSWorkspace,
};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSRect, NSSize, NSString};
use objc2_quartz_core::{
    CAKeyframeAnimation, CAMediaTiming as _, CAMediaTimingFunction, kCAMediaTimingFunctionLinear,
};

use super::Frame;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Way {
    Out,
    Home,
    /// It gives way where it is, and is unseen until it is shown as something else.
    Fold,
}

/// As much of a chat as the card begins and ends as: no larger than it is there itself.
const CHAT: NSSize = NSSize {
    width: 480.0,
    height: 640.0,
};

/// With Reduce Motion the card comes and goes in this.
const CALM: f64 = 0.15;
/// A card called elsewhere at the very end of its way still goes there, and does not jump.
const LEAST: f64 = 0.15;

impl Way {
    /// How long it takes, in seconds.
    const fn takes(self, calm: bool) -> f64 {
        match self {
            _ if calm => CALM,
            Self::Out => 0.48,
            Self::Home => 0.36,
            // As long as the page keeps what it showed (`spot-leaves.ts`).
            Self::Fold => 0.12,
        }
    }

    /// How clear the card is at each part of the way, `now` being how clear it is as it sets out.
    fn fades(self, calm: bool, now: f64) -> Vec<(f64, f64)> {
        match self {
            Self::Out if calm => vec![(0.0, now), (1.0, 1.0)],
            Self::Home if calm => vec![(0.0, now), (1.0, 0.0)],
            Self::Fold => vec![(0.0, now), (1.0, 0.0)],
            Self::Out => vec![(0.0, now), (1.0 / 3.0, 1.0), (1.0, 1.0)],
            Self::Home => vec![(0.0, now), (0.5, now), (1.0, 0.0)],
        }
    }

    /// What is left of it after so many seconds; none, it is over.
    fn left(self, calm: bool, gone: f64) -> Option<f64> {
        let left = self.takes(calm) - gone;
        (left > 0.0).then_some(left.max(LEAST))
    }
}

/// Where in the chat at `chat` the card begins and ends: as much of it as the card can fill, in its middle and by its foot,
/// where the chat's own field is. Larger, it would be clear past that, and shrink instead of go.
pub(super) fn within(chat: Frame) -> Frame {
    let (width, height) = (chat.width.min(CHAT.width), chat.height.min(CHAT.height));
    Frame {
        x: chat.x + (chat.width - width) / 2.0,
        y: chat.y + chat.height - height,
        width,
        height,
    }
}

/// A way the card is on.
#[derive(Clone, Copy)]
struct Glide {
    way: Way,
    since: Instant,
}

thread_local! {
    static ON: Cell<Option<Glide>> = const { Cell::new(None) };
    /// Where the card is to go once its page is drawn, while it still waits for that.
    static WAITS: Cell<Option<NSRect>> = const { Cell::new(None) };
    /// The number of the last one, by which the end of an earlier one is told from it.
    static TIMES: Cell<u64> = const { Cell::new(0) };
}

fn calm() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

fn begins(way: Way) -> u64 {
    let since = Instant::now();
    ON.set(Some(Glide { way, since }));
    WAITS.take();
    counts()
}

/// The number of the next one.
fn counts() -> u64 {
    TIMES.set(TIMES.get() + 1);
    TIMES.get()
}

/// So many seconds are left of the way it is on out of the chat.
fn left(calm: bool) -> Option<f64> {
    let on = ON.get().filter(|on| on.way == Way::Out)?;
    on.way.left(calm, on.since.elapsed().as_secs_f64())
}

/// Whether how clear the card is, is its way's to say.
pub(super) fn is_on() -> bool {
    is_home() || is_folding() || WAITS.get().is_some() || left(calm()).is_some()
}

pub(super) fn is_folding() -> bool {
    ON.get().is_some_and(|on| on.way == Way::Fold)
}

pub(super) fn is_home() -> bool {
    ON.get().is_some_and(|on| on.way == Way::Home)
}

/// The card, still unseen, is where it sets out from.
pub(super) fn stands(panel: &NSPanel, from: NSRect) {
    rests(panel, 0.0);
    panel.setFrame_display(from, true);
}

/// It sets out for `to` as soon as its page is drawn: out of sight till now, a page has drawn nothing, and an empty card would
/// be seen to go.
pub(super) fn comes(panel: &Retained<super::Panel>, page: &NSView, to: NSRect) {
    let time = counts();
    ON.take();
    WAITS.set(Some(to));
    let panel = panel.clone();
    super::drawn::once(page, move || {
        if let Some(to) = WAITS.get().filter(|_| TIMES.get() == time) {
            out(&panel, to);
        }
    });
}

/// It goes to `to` and is seen, from where it is.
pub(super) fn out(panel: &NSPanel, to: NSRect) {
    let calm = calm();
    begins(Way::Out);
    if calm {
        rests(panel, panel.alphaValue());
        panel.setFrame_display(to, true);
    }
    fades(panel, Way::Out, calm);
    runs(Way::Out.takes(calm), None, || goes(panel, to, calm));
}

/// It is there at once and unseen: nobody wants it over what they look at.
pub(super) fn stays(panel: &NSPanel, to: NSRect) {
    counts();
    ON.take();
    WAITS.take();
    panel.setFrame_display(to, true);
}

/// It gives way where it is.
pub(super) fn folds(panel: &NSPanel) {
    begins(Way::Fold);
    fades(panel, Way::Fold, calm());
    runs(Way::Fold.takes(false), None, || {
        panel.animator().setAlphaValue(0.0);
    });
}

/// On its way out it goes on to `to`, which its page has drawn it for meanwhile. False, it is on none.
pub(super) fn follows(panel: &NSPanel, to: NSRect) -> bool {
    if WAITS.get().is_some() {
        WAITS.set(Some(to));
        return true;
    }
    let calm = calm();
    let Some(left) = left(calm) else { return false };
    if calm {
        panel.setFrame_display(to, true);
    } else {
        runs(left, None, || goes(panel, to, false));
    }
    true
}

/// It goes to `to`, or, none, stays, and is gone; `then` once it is, but not where it was called elsewhere on its way.
pub(super) fn home(panel: &NSPanel, to: Option<NSRect>, then: impl Fn() + 'static) {
    let calm = calm();
    let time = begins(Way::Home);
    let ended = RcBlock::new(move || {
        steady(|| {
            if is_home() && TIMES.get() == time {
                then();
            }
        });
    });
    fades(panel, Way::Home, calm);
    runs(Way::Home.takes(calm), Some(&ended), || {
        if let Some(to) = to {
            goes(panel, to, calm);
        }
        panel.animator().setAlphaValue(0.0);
    });
}

/// Out of sight, it is on no way any more.
pub(super) fn ends(panel: &NSPanel) {
    let waited = WAITS.take().is_some();
    if ON.take().is_some() || waited {
        rests(panel, 1.0);
    }
}

/// Nothing moves any more, and it is as clear as that.
fn rests(panel: &NSPanel, clear: f64) {
    // SAFETY: an empty dictionary holds nothing of a wrong type.
    unsafe { panel.setAnimations(&NSDictionary::new()) };
    let at = panel.frame();
    // A way is ended by another one, which takes no time.
    runs(0.0, None, || {
        panel.animator().setFrame_display(at, false);
        panel.animator().setAlphaValue(clear);
    });
    panel.setAlphaValue(clear);
}

fn goes(panel: &NSPanel, to: NSRect, calm: bool) {
    if !calm {
        panel.animator().setFrame_display(to, true);
    }
}

/// How the card comes or goes clear from now on. One coming out is begun at once: its way may be begun anew for another place,
/// and this is not.
fn fades(panel: &NSPanel, way: Way, calm: bool) {
    let parts = way.fades(calm, panel.alphaValue());
    let numbers = |of: fn(&(f64, f64)) -> f64| {
        let all: Vec<_> = parts
            .iter()
            .map(|part| NSNumber::new_f64(of(part)))
            .collect();
        NSArray::from_retained_slice(&all)
    };
    let fade = CAKeyframeAnimation::animation();
    fade.setKeyTimes(Some(&numbers(|part| part.0)));
    // SAFETY: Core Animation's static name; the values of a number are numbers; the one key is AppKit's own name of what is
    // changed by them.
    unsafe {
        let even = CAMediaTimingFunction::functionWithName(kCAMediaTimingFunctionLinear);
        fade.setTimingFunction(Some(&even));
        fade.setValues(Some(numbers(|part| part.1).cast_unchecked()));
        fade.setDuration(way.takes(calm));
        let key = NSString::from_str("alphaValue");
        let fade: Retained<AnyObject> = Retained::cast_unchecked(fade);
        panel.setAnimations(&NSDictionary::from_retained_objects(&[&*key], &[fade]));
    }
    if way == Way::Out {
        runs(way.takes(calm), None, || {
            panel.animator().setAlphaValue(1.0);
        });
    }
}

/// Runs what `work` changes in so many seconds.
fn runs(seconds: f64, ended: Option<&RcBlock<dyn Fn()>>, work: impl Fn()) {
    let changes = RcBlock::new(|context: NonNull<NSAnimationContext>| {
        // SAFETY: the system hands the block its own context, alive while the block runs.
        let context = unsafe { context.as_ref() };
        context.setDuration(seconds);
        // The system's own ease for a sheet: it can be followed by the eye all the way, and has no hard stop.
        let eases = CAMediaTimingFunction::functionWithControlPoints(0.32, 0.72, 0.0, 1.0);
        context.setTimingFunction(Some(&eases));
        work();
    });
    NSAnimationContext::runAnimationGroup_completionHandler(&changes, ended.map(|ended| &**ended));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_begins_in_the_middle_of_the_chat_by_its_foot() {
        let chat = Frame {
            x: 300.0,
            y: 63.0,
            width: 900.0,
            height: 780.0,
        };
        let from = within(chat);
        assert_eq!((from.width, from.height), (480.0, 640.0));
        assert_eq!(from.x + from.width / 2.0, chat.x + chat.width / 2.0);
        assert_eq!(from.y + from.height, chat.y + chat.height);
        // One in a narrow pane is as wide as that.
        let narrow = Frame {
            width: 360.0,
            height: 500.0,
            ..chat
        };
        assert_eq!(within(narrow), narrow);
    }

    #[test]
    fn out_it_is_whole_after_a_third_of_the_way_and_home_it_fades_in_the_last_half() {
        assert_eq!(Way::Out.takes(false), 0.48);
        assert_eq!(
            Way::Out.fades(false, 0.0),
            [(0.0, 0.0), (1.0 / 3.0, 1.0), (1.0, 1.0)]
        );
        assert_eq!(Way::Home.takes(false), 0.36);
        assert_eq!(
            Way::Home.fades(false, 1.0),
            [(0.0, 1.0), (0.5, 1.0), (1.0, 0.0)]
        );
        // Called home while it still comes, it never gets clearer on its way.
        assert_eq!(Way::Home.fades(false, 0.4)[1], (0.5, 0.4));
    }

    #[test]
    fn with_less_motion_it_only_comes_and_goes_clear() {
        for way in [Way::Out, Way::Home] {
            assert_eq!(way.takes(true), 0.15);
            assert_eq!(way.fades(true, 0.5).len(), 2);
        }
    }

    #[test]
    fn begun_again_on_its_way_it_takes_what_is_left_of_it() {
        let left = Way::Out.left(false, 0.1).unwrap_or_default();
        assert!((left - 0.38).abs() < 1e-9);
        assert_eq!(Way::Out.left(false, 0.47), Some(LEAST));
        assert_eq!(Way::Out.left(false, 0.48), None);
    }
}
