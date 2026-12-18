//! The page's commands for the app's own updates, and the app's coming back to the front that has
//! the updater look. The page asks with these (`plugin:localix-phone|update_*`) and hears each
//! change as an event: `update://state` (the app's update, the automatic setting, the last look)
//! and `local://server` (a server's versions, what is newer for it, the steps of an update). A
//! server's own update is `local_update` (`crate::commands`).
//!
//! - `update_state`: where updates stand; the app's start, so it also looks when that is due.
//! - `update_check`: looks now, whatever the time since the last look.
//! - `update_app`: downloads the app's update and hands it to Android's installer.
//! - `update_set_auto { on }`: whether servers bring updates in on their own.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager as _, Wry};

use super::status::UpdateView;
use super::store;
use super::updater::Updater;
use super::{apk, servers};
use crate::commands::manager;
use crate::local::manager::Manager;

type Answer<T> = Result<T, String>;

/// Serializes first-time creation of [`Updater`].
static UPDATER_INIT: Mutex<()> = Mutex::new(());

/// Coalesces paired `RunEvent::Resumed` and `WindowEvent::Resumed` callbacks fired together when
/// Android brings the activity back to the front.
static LAST_RESUME: Mutex<Option<Instant>> = Mutex::new(None);

/// Minimum spacing between resume-triggered update checks.
const RESUME_DEDUP: Duration = Duration::from_secs(2);

/// The updater, made with the servers' manager at the first use.
fn updater(app: &AppHandle<Wry>) -> Answer<Arc<Updater>> {
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        return Ok(Arc::clone(&updater));
    }
    let _guard = UPDATER_INIT.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        return Ok(Arc::clone(&updater));
    }
    let manager = manager(app)?;
    let made = Arc::new(Updater::new(app.clone(), &manager.paths.files));
    app.manage(Arc::clone(&made));
    app.try_state::<Arc<Updater>>()
        .map(|state| Arc::clone(&state))
        .ok_or_else(|| "the updater could not be stored".to_owned())
}

/// Runs `work` off the async threads with the updater and the servers' manager.
async fn blocking<T: Send + 'static>(
    app: AppHandle<Wry>,
    work: impl FnOnce(Arc<Updater>, Arc<Manager>) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || work(updater(&app)?, manager(&app)?))
        .await
        .map_err(|error| error.to_string())?
}

/// Where updates stand; looks for the manifest when that is due.
#[tauri::command]
pub(crate) async fn update_state(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, manager| {
        updater.look(&manager, false);
        Ok(updater.view())
    })
    .await
}

/// Looks for the manifest now.
#[tauri::command]
pub(crate) async fn update_check(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, manager| {
        updater.look(&manager, true);
        Ok(updater.view())
    })
    .await
}

/// Downloads the app's update and hands it to Android's installer.
#[tauri::command]
pub(crate) async fn update_app(app: AppHandle<Wry>) -> Answer<UpdateView> {
    blocking(app, |updater, _| {
        apk::start(&updater);
        Ok(updater.view())
    })
    .await
}

/// Sets whether servers bring updates in on their own.
#[tauri::command]
pub(crate) async fn update_set_auto(app: AppHandle<Wry>, on: bool) -> Answer<UpdateView> {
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

/// The app came back to the front (Android's `onResume`): the updater looks when that is due.
pub(crate) fn resumed(app: &AppHandle<Wry>) {
    {
        let mut last = LAST_RESUME.lock().unwrap_or_else(PoisonError::into_inner);
        let now = Instant::now();
        if last.is_some_and(|prev| now.saturating_duration_since(prev) < RESUME_DEDUP) {
            return;
        }
        *last = Some(now);
    }
    // Off the main thread: the Kotlin side answers there.
    let app = app.clone();
    std::thread::spawn(move || {
        if let (Ok(updater), Ok(manager)) = (updater(&app), manager(&app)) {
            updater.look(&manager, false);
        }
    });
}
