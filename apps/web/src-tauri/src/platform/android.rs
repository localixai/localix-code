//! Android: the window drawn edge to edge and its bridge for the page (the phone plugin), the
//! hand's touches, links to the phone's own apps, the Back key, the ground under the bars, and the
//! servers this phone runs for itself (the phone plugin's `local_*` commands), and the account's
//! sign-in coming back from the phone's browser by the app's own scheme (`ai.localix.code:`,
//! RFC 8252's private-use scheme; `tauri.android.conf.json`), and the page's few secrets kept in
//! the app's private files (the phone plugin's `kept_*` commands).

use tauri::{Builder, Wry};

use super::Platform;

/// The app on Android.
pub(crate) struct Android;

impl Platform for Android {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        builder
            .plugin(tauri_plugin_haptics::init())
            .plugin(tauri_plugin_localix_phone::init())
            .plugin(tauri_plugin_deep_link::init())
    }

    const CAPABILITIES: &'static [&'static str] = &[
        "haptics",
        "window-feel",
        "links",
        "back-key",
        "ground",
        "servers",
        "returns",
        "kept",
    ];
}
