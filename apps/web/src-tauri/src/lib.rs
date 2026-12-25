//! Localix Code, one app on every system: a WebView that shows the Web's page (`apps/web/app`,
//! built into `apps/web/dist-app`). The page is the whole client: it runs the shared chat core
//! and reaches localixd itself; the shell gives it what only an app has, by system
//! (`platform`, one strategy each), tells the page which capabilities it has, and keeps the
//! WebView on it (`stays`).

#[cfg(any(target_os = "macos", target_os = "android"))]
mod loopback;
#[cfg(any(target_os = "macos", target_os = "android"))]
mod pages;
mod platform;
mod stays;

use platform::{Current, Platform, capabilities_script};
use stays::stays_in_app;
use tauri::Manager as _;

/// Starts the app: one window with the page, the opener on every system (a link the person chose
/// goes to their own browser or app), the system's own part, the capabilities' script, and the rule
/// that the window loads the app's own page alone (`stays`). On a phone this is the app's entry
/// point.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let told = tauri::plugin::Builder::<tauri::Wry>::new("localix-shell")
        .js_init_script(capabilities_script(Current::CAPABILITIES))
        .on_navigation(|webview, url| {
            let build = &webview.config().build;
            stays_in_app(url, build.dev_url.as_ref().filter(|_| tauri::is_dev()))
        })
        .build();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(told);
    let app = Current::attach(app);
    match app.build(tauri::generate_context!()) {
        Ok(app) => app.run(|app, event| Current::ran(app, &event)),
        // Nothing is shown yet when the app cannot start: the system's log is where it is read.
        Err(error) => eprintln!("Localix Code could not start: {error}"),
    }
}
