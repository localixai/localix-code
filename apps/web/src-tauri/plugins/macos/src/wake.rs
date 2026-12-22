//! The system's notifications the shell follows for the app's whole life: this Mac or its displays
//! waking (`follow_wake`), so every `WebView` is woken after sleep, a window out of full screen
//! (`follow_full_screen_left`), told once the system's own animation is over, and the display's
//! accessibility settings changed (`follow_display`), whichever app is in front.

use std::ptr::NonNull;
use std::sync::Arc;

use block2::RcBlock;
use objc2_app_kit::{
    NSWindowDidExitFullScreenNotification, NSWorkspace,
    NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification, NSWorkspaceDidWakeNotification,
    NSWorkspaceScreensDidWakeNotification,
};
use objc2_foundation::{NSNotification, NSNotificationCenter, NSNotificationName};

/// Calls `heard` at each of `names` on `center`, for the lifetime of the process.
fn follow(
    center: &NSNotificationCenter,
    names: &[&NSNotificationName],
    heard: Box<dyn Fn() + Send + Sync>,
) {
    let heard = Arc::new(heard);
    for name in names {
        let notify = Arc::clone(&heard);
        let block = RcBlock::new(move |_note: NonNull<NSNotification>| {
            notify();
        });
        // SAFETY: `name` is a valid NSNotificationName and `block` stays alive through the
        // retained observer token leaked for the process lifetime.
        let observer = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
        };
        std::mem::forget(observer);
    }
}

/// Calls `heard` whenever this Mac or its displays wake from sleep.
pub fn follow_wake(heard: Box<dyn Fn() + Send + Sync>) {
    // SAFETY: both are AppKit's static names, valid for the process's lifetime.
    let names = unsafe {
        [
            NSWorkspaceDidWakeNotification,
            NSWorkspaceScreensDidWakeNotification,
        ]
    };
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    follow(&center, &names, heard);
}

/// Calls `heard` whenever a window of the app has left full screen, its animation over.
pub fn follow_full_screen_left(heard: Box<dyn Fn() + Send + Sync>) {
    // SAFETY: AppKit's static name, valid for the process's lifetime.
    let name = unsafe { NSWindowDidExitFullScreenNotification };
    follow(&NSNotificationCenter::defaultCenter(), &[name], heard);
}

/// Calls `heard` whenever Reduce Transparency, Increase Contrast or their like is changed.
pub fn follow_display(heard: Box<dyn Fn() + Send + Sync>) {
    // SAFETY: AppKit's static name, valid for the process's lifetime.
    let name = unsafe { NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification };
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    follow(&center, &[name], heard);
}
