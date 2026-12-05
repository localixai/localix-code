//! The page's commands for updates, and the app's coming back to the front that has the updater
//! look. The page asks with these and hears each change as an event: `update://state` (the app's
//! update, the automatic setting, the last look) and `local://server` (a server's versions, what
//! is newer for it, and the steps of an update under way).
//!
//! - `update_state`: where updates stand; the app's start, so it also looks when that is due.
//! - `update_check`: looks now, whatever the time since the last look.
//! - `update_app`: downloads the app's update and hands it to Android's installer.
//! - `update_server { id, layer }`: brings `all`, `system`, `localixd` or one agent into a server.
//! - `update_set_auto { on }`: whether servers bring updates in on their own.

use std::sync::Arc;

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager as _, RunEvent, WindowEvent, Wry};

use super::offer::Choice;
use super::status::UpdateView;
use super::store;
use super::updater::Updater;
use super::{apk, servers};
use crate::android::manager;
use crate::local::manager::ServerView;

type Answer<T> = Result<T, String>;

/// The updater, made with the servers' manager at the first use.
fn updater(app: &AppHandle<Wry>) -> Answer<Arc<Updater>> {
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        return Ok(Arc::clone(&updater));
    }
    let manager = manager(app)?;
    let made = Arc::new(Updater::new(app.clone(), &manager.paths.files));
    app.manage(Arc::clone(&made));
    Ok(Arc::clone(&app.state::<Arc<Updater>>()))
}

/// Runs `work` off the async threads with the updater and the servers' manager.
async fn blocking<T: Send + 'static>(
    app: AppHandle<Wry>,
    work: impl FnOnce(Arc<Updater>, Arc<crate::local::manager::Manager>) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || work(updater(&app)?, manager(&app)?))
        .await
        .map_err(|error| error.to_string())?
}

/// Where updates stand; looks for the manifest when that is due.
#[tauri::command]
pub async fn update_state(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, manager| {
        updater.look(&manager, false);
        Ok(updater.view())
    })
    .await
}

/// Looks for the manifest now.
#[tauri::command]
pub async fn update_check(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, manager| {
        updater.look(&manager, true);
        Ok(updater.view())
    })
    .await
}

/// Downloads the app's update and hands it to Android's installer.
#[tauri::command]
pub async fn update_app(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, _| {
        apk::start(&updater);
        Ok(updater.view())
    })
    .await
}

/// Brings `layer` (`all`, `system`, `localixd` or an agent's key) into server `id`.
#[tauri::command]
pub async fn update_server(app: AppHandle<Wry>, id: String, layer: String) -> Answer<ServerView> {
    let choice = Choice::of(&layer).ok_or_else(|| format!("no such layer: {layer}"))?;
    blocking(app, move |_, manager| {
        servers::update(&manager, &id, choice, true).map_err(|error| error.to_string())
    })
    .await
}

/// Sets whether servers bring updates in on their own.
#[tauri::command]
pub async fn update_set_auto(app: AppHandle<Wry>, on: bool) -> Answer<UpdateView> {
    blocking(app, move |updater, manager| {
        store::set_auto(&updater.dir, on).map_err(|error| error.to_string())?;
        if on {
            servers::apply_all(&manager);
        }
        updater.tell();
        Ok(updater.view())
    })
    .await
}

/// Has the updater look each time the app comes back to the front (Android's `onResume`).
pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("updates")
        .on_event(|app, event| {
            let resumed = matches!(
                event,
                RunEvent::Resumed
                    | RunEvent::WindowEvent {
                        event: WindowEvent::Resumed,
                        ..
                    }
            );
            if resumed {
                // Off the main thread: the Kotlin side answers there.
                let app = app.clone();
                std::thread::spawn(move || {
                    if let (Ok(updater), Ok(manager)) = (updater(&app), manager(&app)) {
                        updater.look(&manager, false);
                    }
                });
            }
        })
        .build()
}
