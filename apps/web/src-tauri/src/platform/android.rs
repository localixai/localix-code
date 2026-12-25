//! Android: the window drawn edge to edge and its bridge for the page (the phone plugin), the
//! hand's touches, links to the phone's own apps, the Back key, the ground under the bars, and the
//! servers this phone runs for itself (the servers plugin, `localix-servers`), and the account's
//! sign-in coming back from the phone's browser by the app's own scheme (`ai.localix.code:`,
//! RFC 8252's private-use scheme; `tauri.android.conf.json`), the page's few secrets kept in the
//! app's private files (the phone plugin's `kept_*` commands), what other apps share into this one
//! (the phone plugin's `shared`), and web pages inside the window
//! (`pages`, the capability `pages`; the agent's hands in them are the Mac's alone), a port of
//! another computer listened for here among them (`loopback`, the capability `loopback`).

mod pages;

use tauri::{Builder, Wry};

use super::Platform;
use crate::loopback;

/// The app on Android.
pub(crate) struct Android;

impl Platform for Android {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        builder
            .plugin(tauri_plugin_haptics::init())
            .plugin(tauri_plugin_clipboard_manager::init())
            .plugin(tauri_plugin_localix_phone::init())
            .plugin(tauri_plugin_localix_phone::init_pages())
            .plugin(tauri_plugin_localix_servers::init())
            .plugin(tauri_plugin_deep_link::init())
            .invoke_handler(tauri::generate_handler![
                pages::page_open,
                pages::page_close,
                pages::page_place,
                pages::page_go,
                pages::page_find,
                pages::page_size,
                pages::page_pick,
                pages::page_marks,
                pages::page_unpick,
                loopback::port_listen,
                loopback::port_stop,
                loopback::port_write,
                loopback::port_end,
                loopback::port_drop,
                loopback::port_took,
            ])
            .on_window_event(|window, event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    loopback::forget(window.label());
                }
            })
    }

    const CAPABILITIES: &'static [&'static str] = &[
        "haptics",
        "clipboard",
        "window-feel",
        "links",
        "back-key",
        "ground",
        "phone",
        "returns",
        "kept",
        "notices",
        "shared",
        "recents",
        "pages",
        "loopback",
        "downloads",
        "servers",
    ];
}
