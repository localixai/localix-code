//! System wake notifications on macOS: observes `NSWorkspaceDidWakeNotification` and
//! `NSWorkspaceScreensDidWakeNotification` on the shared workspace's notification center so the
//! shell can wake every WebView after sleep or screen wake.

use std::ptr::NonNull;
use std::sync::Arc;

use block2::RcBlock;
use objc2_app_kit::{
    NSWorkspace, NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification,
};
use objc2_foundation::NSNotification;

/// Calls `heard` whenever this Mac or its displays wake from sleep.
/// Registered for the lifetime of the process.
pub fn follow_wake(heard: Box<dyn Fn() + Send + Sync>) {
    let heard = Arc::new(heard);
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: `NSWorkspaceDidWakeNotification` and `NSWorkspaceScreensDidWakeNotification` are
    // AppKit static notification names that remain valid for the entire process lifetime.
    let names = unsafe {
        [
            NSWorkspaceDidWakeNotification,
            NSWorkspaceScreensDidWakeNotification,
        ]
    };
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
