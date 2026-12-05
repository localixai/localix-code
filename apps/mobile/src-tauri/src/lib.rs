//! Localix Code for phones: a WebView that shows the phone's page (`apps/mobile/src`, built into
//! `apps/mobile/dist`). The page is the whole client: it runs the shared chat core and reaches
//! localixd over the daemon's loopback WebSocket; this shell's own commands set up and run the
//! servers on the phone itself.
//!
//! Each platform's own work sits behind its own module, so one codebase serves both:
//!
//! - Android (`android`): the phone runs its own servers. The app sets each up in one tap (an
//!   Ubuntu system under proot in its own storage, localixd and the agents the person chose),
//!   starts it, keeps it alive in a foreground service, and the page connects to it over
//!   `127.0.0.1` like any other server (`local`, the page's commands in `android`).
//! - iOS: no daemon can run on the phone, so the page will reach a daemon on another machine
//!   through localixd's link (the end-to-end encrypted stream a service relays). Nothing of it
//!   lives here yet; `tauri ios init` adds `gen/apple` beside `gen/android` with no change to
//!   this crate.

#[cfg(target_os = "android")]
pub mod android;
pub mod local;
pub mod update;

/// Starts the app: one window with the page, the opener, through which a link the person chose to
/// open goes to the phone's browser, and the phone's haptics, which the page plays when the
/// person keeps them on. On a phone this is the app's entry point.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_haptics::init());
    #[cfg(target_os = "android")]
    let app = android::attach(app);
    if let Err(error) = app.run(tauri::generate_context!()) {
        // Nothing is shown yet when the app cannot start: the system's log is where it is read.
        eprintln!("Localix Code could not start: {error}");
    }
}
