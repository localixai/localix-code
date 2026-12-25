//! What Localix Code's app does on macOS with the system's own objects, where the bindings ask
//! `unsafe`: a press on one of its notices, told back by the notice's key (`follow_clicks`), the
//! system's wake, a display's change and a window out of full screen (`wake`), the fingers on the
//! trackpad (`trackpad`), the menu of its icon in the Dock (`dock`), the app's registered defaults (`defaults`), and the in-app browser's
//! pages, each a WebKit view of its own over the window's page (`pages`).
//! Elsewhere nothing.

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "a class of the app's own is defined only with `unsafe`"
)]
mod clicks;

#[cfg(target_os = "macos")]
pub use clicks::follow_clicks;

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "observing the system's notifications requires unsafe AppKit/Foundation calls"
)]
mod wake;

#[cfg(target_os = "macos")]
pub use wake::{follow_display, follow_full_screen_left, follow_wake};

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "the app's own events are read through a block AppKit calls with raw pointers"
)]
mod trackpad;

#[cfg(target_os = "macos")]
pub use trackpad::follow_fingers;

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "the Dock asks the app's delegate for its menu, a method added to its class by `unsafe`"
)]
pub mod dock;

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "registering defaults asks `unsafe` for the property-list values it takes"
)]
pub mod defaults;

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "WebKit's views, stores, worlds and delegates are reached only through `unsafe` calls"
)]
pub mod pages;
