//! The phone plugin: what is native on a phone for Localix Code's app. On Android its Kotlin
//! class (`android/src/main/java/PhonePlugin.kt`) is loaded with the window: it draws the window
//! edge to edge and gives the page its bridge; and the plugin runs the phone's own servers
//! ([`local`]): an Ubuntu system under proot in the app's storage with localixd and the agents a
//! person chose, started on a loopback port the page connects to, kept alive by a foreground
//! service. The page asks for them with the plugin's commands (`commands`, Android only) and hears
//! each change as an event (`local://server`, `local://open`). It keeps the page's few secrets
//! (an account's refresh token) in the app's private files ([`kept`]). On iOS and on a computer the
//! plugin is there and does nothing; the servers' pure parts are built and tested everywhere.

pub mod kept;
pub mod local;
pub mod update;

#[cfg(test)]
mod android_res_tests;

#[cfg(target_os = "android")]
mod commands;

use tauri::Wry;
use tauri::plugin::{Builder, TauriPlugin};

/// The Kotlin side's package, where Tauri finds `PhonePlugin`.
#[cfg(target_os = "android")]
const ANDROID_PACKAGE: &str = "ai.localix.code.phone";

/// Builds the plugin. On Android it registers the Kotlin class, which draws the window and gives
/// the page its bridge as the window is made, keeps its handle for the servers (`local::bridge`)
/// and answers the servers' commands.
pub fn init() -> TauriPlugin<Wry> {
    let builder = Builder::new("localix-phone");
    #[cfg(target_os = "android")]
    let builder = builder
        .invoke_handler(commands::handler())
        .setup(|app, api| {
            use tauri::Manager as _;
            let handle = api.register_android_plugin(ANDROID_PACKAGE, "PhonePlugin")?;
            app.manage(local::bridge::Bridge(handle));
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
