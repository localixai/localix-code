//! The apps of this Mac as the system's workspace knows them, with no leave of the person's: whether one runs and when it ends,
//! which is in front and where its window stands, and the one the person was in before this one, which has the front again as the
//! card is to open over it.

use std::cell::{Cell, RefCell};
use std::ptr::NonNull;
use std::time::{Duration, Instant};

use block2::RcBlock;
use localix_steady::steady;
use objc2::rc::Retained;
use objc2_app_kit::{
    NSApplicationActivationOptions, NSApplicationActivationPolicy, NSRunningApplication,
    NSWorkspace, NSWorkspaceApplicationKey, NSWorkspaceDidActivateApplicationNotification,
    NSWorkspaceDidTerminateApplicationNotification,
};

use objc2_foundation::{NSNotification, NSNotificationName, NSString};

use crate::card::{Frame, window_of};

/// What is done once an app is in front, and since when it waits.
type Then = (Instant, Box<dyn FnOnce()>);

thread_local! {
    /// The last app in front that is not this one.
    static LAST: RefCell<Option<Retained<NSRunningApplication>>> = const { RefCell::new(None) };
    /// Whether this app is the one in front, as the system told last; none, it has told of none yet.
    static OWN: Cell<Option<bool>> = const { Cell::new(None) };
    /// What waits for it to be in front again.
    static THEN: Cell<Option<Then>> = const { Cell::new(None) };
}

/// So long an app may take to come in front. One that comes later comes by the person, who has gone on.
const COMES: Duration = Duration::from_secs(2);

/// Whether this app is the one in front. A card of its that has the keys makes it none.
#[must_use]
pub fn is_front() -> bool {
    let own = NSRunningApplication::currentApplication().processIdentifier();
    in_front().is_some_and(|front| front.processIdentifier() == own)
}

/// The app in front. As the system tells that another one has come there, it still gives the one before it to who asks: so what it
/// told last goes before what it answers.
pub(crate) fn in_front() -> Option<Retained<NSRunningApplication>> {
    match OWN.get() {
        Some(true) => Some(NSRunningApplication::currentApplication()),
        Some(false) => LAST.with_borrow(Clone::clone),
        None => NSWorkspace::sharedWorkspace().frontmostApplication(),
    }
}

/// Where the window of the app the person is in stands, where it has one; none, this app is in front. While the system
/// asks them something that is the one they were in.
#[must_use]
pub fn front() -> Option<Option<Frame>> {
    let front = in_front().filter(|front| !only_asks(front));
    let app = front.or_else(|| LAST.with_borrow(Clone::clone))?;
    let id = app.processIdentifier();
    let own = NSRunningApplication::currentApplication().processIdentifier();
    (id != own).then(|| window_of(id))
}

/// Whether the app of this id runs.
#[must_use]
pub fn runs(id: &str) -> bool {
    let id = NSString::from_str(id);
    let running = NSRunningApplication::runningApplicationsWithBundleIdentifier(&id);
    running.iter().any(|app| !app.isTerminated())
}

/// Whether another copy of this app, by this id, runs beside this one.
#[must_use]
pub fn others_run(id: &str) -> bool {
    let own = NSRunningApplication::currentApplication().processIdentifier();
    let id = NSString::from_str(id);
    let running = NSRunningApplication::runningApplicationsWithBundleIdentifier(&id);
    running
        .iter()
        .any(|app| !app.isTerminated() && app.processIdentifier() != own)
}

/// What puts the system's own questions up, such as whether a program may hear the microphone.
const ASKER: &str = "com.apple.UserNotificationCenter";

/// Whether that is the system with a question, and no app the person has gone to: answered, the one they were in is in
/// front again.
pub(crate) fn only_asks(app: &NSRunningApplication) -> bool {
    app.bundleIdentifier()
        .is_some_and(|id| id.to_string() == ASKER)
}

/// Calls `heard` each time the app of this id has ended, for this app's whole life.
pub fn follow_ended(id: &'static str, heard: Box<dyn Fn() + Send + Sync>) {
    // SAFETY: AppKit's static name, valid for the process's lifetime.
    let name = unsafe { NSWorkspaceDidTerminateApplicationNotification };
    follow(name, move |app| {
        if app
            .bundleIdentifier()
            .is_some_and(|its| its.to_string() == id)
        {
            heard();
        }
    });
}

/// Keeps in mind the app the person is in, for [`give_back`], and tells `heard` each time one comes in front: whether it is
/// this one. Called once, on the main thread.
pub fn follow_front(heard: Box<dyn Fn(bool)>) {
    let own = NSRunningApplication::currentApplication().processIdentifier();
    let keep = move |app: Retained<NSRunningApplication>| {
        if only_asks(&app) {
            return;
        }
        let is_own = app.processIdentifier() == own;
        OWN.set(Some(is_own));
        if !is_own {
            LAST.set(Some(app));
            // First: what was asked for is there as the rest hears of the app.
            if let Some((since, then)) = THEN.take()
                && since.elapsed() < COMES
            {
                then();
            }
        }
        heard(is_own);
    };
    if let Some(front) = NSWorkspace::sharedWorkspace().frontmostApplication() {
        keep(front);
    }
    // SAFETY: AppKit's static name, valid for the process's lifetime.
    follow(
        unsafe { NSWorkspaceDidActivateApplicationNotification },
        keep,
    );
}

/// The app the person was in comes in front again, and `then` is called once it is there; at once, where this one is not in
/// front. Not at all, where that one does not come: nothing opens over this app. On the main thread.
pub fn give_back(then: Box<dyn FnOnce()>) {
    if !is_front() {
        return then();
    }
    let own = NSRunningApplication::currentApplication().processIdentifier();
    let last = LAST.with_borrow(Clone::clone);
    let last = last.filter(|last| !last.isTerminated());
    let Some(last) = last.or_else(|| behind(own)) else {
        return;
    };
    THEN.set(Some((Instant::now(), then)));
    if !last.activateWithOptions(NSApplicationActivationOptions::empty()) {
        THEN.set(None);
    }
}

/// The app whose window is the first behind those of `own`, for a person whose last app has ended; where there is none, the
/// Finder, which always runs.
fn behind(own: i32) -> Option<Retained<NSRunningApplication>> {
    let is_app = |app: &Retained<NSRunningApplication>| {
        app.processIdentifier() != own
            && app.activationPolicy() == NSApplicationActivationPolicy::Regular
    };
    let shown = crate::card::in_order().into_iter();
    let shown = shown.filter_map(|id| i32::try_from(id).ok());
    let mut shown = shown.filter_map(NSRunningApplication::runningApplicationWithProcessIdentifier);
    shown.find(is_app).or_else(|| {
        let finder = NSString::from_str("com.apple.finder");
        NSRunningApplication::runningApplicationsWithBundleIdentifier(&finder).firstObject()
    })
}

/// Tells `heard` the app each notice of `name` is of, on the main thread, where the system posts them.
fn follow(
    name: &'static NSNotificationName,
    heard: impl Fn(Retained<NSRunningApplication>) + 'static,
) {
    let block = RcBlock::new(move |note: NonNull<NSNotification>| {
        // SAFETY: the center gives a notification that lives through the call, and the key is AppKit's static one.
        let app = unsafe {
            let info = note.as_ref().userInfo();
            info.and_then(|info| info.objectForKey(NSWorkspaceApplicationKey))
        };
        let app = app.and_then(|app| app.downcast::<NSRunningApplication>().ok());
        if let Some(app) = app {
            steady(|| heard(app));
        }
    });
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: the block is kept with the token, for the process's lifetime.
    let token = unsafe {
        center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
    };
    std::mem::forget(token);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_system_told_last_goes_before_what_it_answers() {
        let own = NSRunningApplication::currentApplication().processIdentifier();
        // Another app has just come in front, and the system may still give this one.
        let other = behind(own);
        LAST.set(other.clone());
        OWN.set(Some(false));
        assert!(!is_front());
        assert_eq!(
            in_front().map(|app| app.processIdentifier()),
            other.map(|app| app.processIdentifier())
        );
        OWN.set(Some(true));
        assert!(is_front() && front().is_none());
    }
}
