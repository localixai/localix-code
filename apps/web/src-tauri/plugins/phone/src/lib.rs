//! The phone plugin: what is native on a phone for Localix Code's app. On Android its Kotlin
//! class (`android/src/main/java/PhonePlugin.kt`) is loaded with the window: it draws the window
//! edge to edge and gives the page its bridge; and the plugin runs the phone's own servers
//! ([`local`]): an Ubuntu system under proot in the app's storage with localixd and the agents a
//! person chose, started on a loopback port the page connects to, kept alive by a foreground
//! service. The page asks for them with the plugin's commands (`commands`, Android only) and hears
//! each change as an event (`local://server`, `local://open`). It keeps the page's few secrets
//! (an account's refresh token) in the app's private files ([`kept`]). The crate also builds a
//! second Tauri plugin, the in-app browser's native side for the shell ([`init_pages`],
//! `localix-pages`, `PagesPlugin.kt`): each web page a `WebView` of its own over the app's. Each
//! plugin registers one Kotlin class (`kotlin.rs`). On iOS and on a computer both are there and do
//! nothing; the servers' pure parts are built and tested everywhere.

pub mod kept;
pub mod local;
pub mod notices;
pub mod recents;
pub mod shared;
pub mod update;

#[cfg(test)]
mod android_res_tests;

#[cfg(target_os = "android")]
mod commands;
#[cfg(target_os = "android")]
mod downloads;
mod kotlin;
#[cfg(target_os = "android")]
pub mod pages;

use tauri::Wry;
use tauri::plugin::{Builder, TauriPlugin};

/// Builds the plugin. On Android it registers its Kotlin class (`kotlin.rs`), which draws the
/// window and gives the page its bridge as the window is made, its handle kept for the servers
/// (`local::bridge`), and answers the servers' commands.
pub fn init() -> TauriPlugin<Wry> {
    let builder = Builder::new(kotlin::PHONE);
    #[cfg(target_os = "android")]
    let builder = builder
        .invoke_handler(commands::handler())
        .setup(|app, api| {
            use tauri::Manager as _;
            app.manage(local::bridge::Bridge(kotlin::register(
                &api,
                kotlin::PHONE,
            )?));
            app.manage(notices::NoticeListener::default());
            Ok(())
        })
        .on_event(|app, event| {
            // The app back in front: the updater looks when that is due (`update::commands`).
            if matches!(
                event,
                tauri::RunEvent::Resumed
                    | tauri::RunEvent::WindowEvent {
                        event: tauri::WindowEvent::Resumed,
                        ..
                    }
            ) {
                update::commands::resumed(app);
            }
        });
    builder.build()
}

/// Builds the in-app browser's plugin, a Tauri plugin of its own (`localix-pages`), so its Kotlin
/// class (`PagesPlugin.kt`) never takes the phone plugin's place. On Android its handle is kept for
/// the shell's page commands (`pages`); it has no commands of the page's. Elsewhere it does
/// nothing.
pub fn init_pages() -> TauriPlugin<Wry> {
    let builder = Builder::new(kotlin::PAGES);
    #[cfg(target_os = "android")]
    let builder = builder.setup(|app, api| {
        use tauri::Manager as _;
        app.manage(pages::Pages(kotlin::register(&api, kotlin::PAGES)?));
        Ok(())
    });
    builder.build()
}
