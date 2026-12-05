//! Localix Code for phones: a WebView that shows the phone's page (`apps/mobile/src`, built into
//! `apps/mobile/dist`). The page is the whole client: it runs the shared chat core and reaches
//! localixd over the daemon's loopback WebSocket, so this shell has no command of its own yet.
//!
//! Each platform's own work sits behind its own module, so one codebase serves both:
//!
//! - Android (`android`): the phone runs its own daemon. Today the person starts it in a Linux
//!   system on the phone; the next step moves that into the app, behind
//!   `android::LocalDaemon`.
//! - iOS: no daemon can run on the phone, so the page will reach a daemon on another machine
//!   through localixd's link (the end-to-end encrypted stream a service relays). Nothing of it
//!   lives here yet; `tauri ios init` adds `gen/apple` beside `gen/android` with no change to
//!   this crate.

#[cfg(target_os = "android")]
pub mod android;

/// Starts the app: one window with the page, and the opener, through which a link the person
/// chose to open goes to the phone's browser. On a phone this is the app's entry point.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default().plugin(tauri_plugin_opener::init());
    if let Err(error) = app.run(tauri::generate_context!()) {
        // Nothing is shown yet when the app cannot start: the system's log is where it is read.
        eprintln!("Localix Code could not start: {error}");
    }
}
