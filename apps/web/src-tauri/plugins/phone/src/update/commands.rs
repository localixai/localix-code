//! The page's commands for the app's own update, and the app's coming back to the front that has
//! the updater look. The page asks with these (`plugin:localix-phone|update_*`) and hears each
//! change as the event `update://state` (the app's update, the last look).
//!
//! - `update_state`: where the update stands; the app's start, so it also looks when that is due.
//! - `update_check`: looks now, whatever the time since the last look.
//! - `update_app`: downloads the app's update and hands it to Android's installer.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager as _, Wry};

use super::apk;
use super::status::UpdateView;
use super::updater::Updater;
use crate::bridge::Bridge;

type Answer<T> = Result<T, String>;

/// Serializes first-time creation of [`Updater`].
static UPDATER_INIT: Mutex<()> = Mutex::new(());

/// Coalesces paired `RunEvent::Resumed` and `WindowEvent::Resumed` callbacks fired together when
/// Android brings the activity back to the front.
static LAST_RESUME: Mutex<Option<Instant>> = Mutex::new(None);

/// Minimum spacing between resume-triggered update checks.
const RESUME_DEDUP: Duration = Duration::from_secs(2);

/// The updater, made at the first use (the Kotlin side is up by then).
fn updater(app: &AppHandle<Wry>) -> Answer<Arc<Updater>> {
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        return Ok(Arc::clone(&updater));
    }
    let _guard = UPDATER_INIT.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        return Ok(Arc::clone(&updater));
    }
    let paths = app
        .try_state::<Bridge<Wry>>()
        .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?
        .paths()
        .map_err(|error| error.to_string())?;
    let made = Arc::new(Updater::new(app.clone(), &paths.files));
    app.manage(Arc::clone(&made));
    Ok(made)
}

/// Does `work` with the updater off the async threads, and answers with where it then stands.
async fn standing(
    app: AppHandle<Wry>,
    work: impl FnOnce(&Arc<Updater>) + Send + 'static,
) -> Answer<UpdateView> {
    tauri::async_runtime::spawn_blocking(move || {
        let updater = updater(&app)?;
        work(&updater);
        Ok(updater.view())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Where the update stands; looks for the manifest when that is due.
#[tauri::command]
pub(crate) async fn update_state(app: AppHandle<Wry>) -> Answer<UpdateView> {
    standing(app, |updater| updater.look(false)).await
}

/// Looks for the manifest now.
#[tauri::command]
pub(crate) async fn update_check(app: AppHandle<Wry>) -> Answer<UpdateView> {
    standing(app, |updater| updater.look(true)).await
}

/// Downloads the app's update and hands it to Android's installer.
#[tauri::command]
pub(crate) async fn update_app(app: AppHandle<Wry>) -> Answer<UpdateView> {
    standing(app, apk::start).await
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
        if let Ok(updater) = updater(&app) {
            updater.look(false);
        }
    });
}
