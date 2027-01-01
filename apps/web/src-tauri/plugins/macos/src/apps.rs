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
    NSWorkspaceDidTerminateApplicationNotification, NSWorkspaceOpenConfiguration,
};

use objc2_foundation::{NSNotification, NSNotificationName, NSString};

use crate::card::{Frame, window_of};

/// What is done once an app is in front, and since when it waits.
type Then = (Instant, Box<dyn FnOnce()>);

thread_local! {
    /// The last app in front that is not this one.
    static LAST: RefCell<Option<Retained<NSRunningApplication>>> = const { RefCell::new(None) };
    /// What waits for it to be in front again.
    static THEN: Cell<Option<Then>> = const { Cell::new(None) };
}

/// So long an app may take to come in front. One that comes later comes by the person, who has gone on.
const COMES: Duration = Duration::from_secs(2);

/// Whether this app is the one in front. A card of its that has the keys makes it none.
#[must_use]
pub fn is_front() -> bool {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    let own = NSRunningApplication::currentApplication().processIdentifier();
    front.is_some_and(|front| front.processIdentifier() == own)
}

/// An app, by the system's id of it, or its name where it has none, and that name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Named {
    /// The id.
    pub id: String,
    /// The name, as the person reads it.
    pub name: String,
}

fn named(app: &NSRunningApplication) -> Named {
    let name = app.localizedName().map(|name| name.to_string());
    let name = name.unwrap_or_default();
    let id = app.bundleIdentifier().map(|id| id.to_string());
    Named {
        id: id.filter(|id| !id.is_empty()).unwrap_or(name.clone()),
        name,
    }
}

/// The app the person is in, and where its window stands, where it has one; none, this one is in front. While the system
/// asks them something that is the one they were in.
#[must_use]
pub fn front() -> Option<(Named, Option<Frame>)> {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    let front = front.filter(|front| !only_asks(front));
    let app = front.or_else(|| LAST.with_borrow(Clone::clone))?;
    let id = app.processIdentifier();
    let own = NSRunningApplication::currentApplication().processIdentifier();
    (id != own).then(|| (named(&app), window_of(id)))
}

/// The one that runs by that id, as [`front`] tells it.
pub(crate) fn running(id: &str) -> Option<Retained<NSRunningApplication>> {
    let all = NSWorkspace::sharedWorkspace().runningApplications();
    all.iter()
        .find(|app| !app.isTerminated() && named(app).id == id)
}

/// That app comes in front, and `then` is called once it is there; at once, where it is already, or runs no more. On the main
/// thread.
pub fn bring(id: &str, then: Box<dyn FnOnce()>) {
    let app = running(id).filter(|app| !app.isActive());
    let Some(place) = app.and_then(|app| app.bundleURL()) else {
        return then();
    };
    THEN.set(Some((Instant::now(), then)));
    // Opened, as by its icon in the Dock: an app that is not in front itself may not put another there.
    let how = NSWorkspaceOpenConfiguration::configuration();
    how.setActivates(true);
    NSWorkspace::sharedWorkspace()
        .openApplicationAtURL_configuration_completionHandler(&place, &how, None);
}

/// Whether the app of this id runs.
#[must_use]
pub fn runs(id: &str) -> bool {
    let id = NSString::from_str(id);
    let running = NSRunningApplication::runningApplicationsWithBundleIdentifier(&id);
    running.iter().any(|app| !app.isTerminated())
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
