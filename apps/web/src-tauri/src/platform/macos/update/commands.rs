//! The app's updates as the page reads and asks them on this Mac, by the same names and shape as
//! the phone's (`update_state`, `update_check`, `update_app`, the `update://state` event), so one
//! page reads both. As the app starts, `begin` tells the page each change and makes the first
//! look; `focused` looks again as the window comes to the front, when that is due.
//!
//! - `update_state`: where updates stand.
//! - `update_check`: looks now, whatever the time since the last look.
//! - `update_app`: an update offered or failed fetched again; one ready put in place, and the
//!   app started again as it.

use std::sync::Arc;

use localix_code_update::status::{AppState, UpdateView};
use localix_code_update::trust;
use tauri::{AppHandle, Emitter as _, Manager as _, State, Wry};

use super::{Given, Updater, place};

/// The event the page hears each change by.
const EVENT: &str = "update://state";

/// The updater of this app: its version, its own folder, the channel's address and key. An app no
/// release made is given no key, so it offers no update it would then refuse to put in its place.
pub(crate) fn of_this_app(app: &AppHandle<Wry>) -> Updater {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("localix-code"));
    let key = match place::takes_updates() {
        true => trust::RELEASE_KEY,
        false => "",
    };
    Updater::new(Given {
        current: app.package_info().version.to_string(),
        dir: dir.join("update"),
        url: trust::MANIFEST_URL.to_owned(),
        key: key.to_owned(),
        plain_http: trust::TEST_BUILD,
        platform: localix_code_update::this_platform(),
        place: place::of_this_app,
        trusted: place::trusted,
    })
}

/// The page told each change, and the first look made.
pub(crate) fn begin(app: &AppHandle<Wry>, updater: &Arc<Updater>) {
    let (app, watched) = (app.clone(), Arc::downgrade(updater));
    updater.on_change(Arc::new(move || {
        if let Some(updater) = watched.upgrade()
            && let Err(why) = app.emit(EVENT, updater.view())
        {
            eprintln!("app update: the page was not told: {why}");
        }
    }));
    updater.look(false);
}

/// The window came to the front: a look when one is due.
pub(crate) fn focused(app: &AppHandle<Wry>) {
    if let Some(updater) = app.try_state::<Arc<Updater>>() {
        updater.look(false);
    }
}

/// Where updates stand.
#[tauri::command]
pub(crate) fn update_state(updater: State<'_, Arc<Updater>>) -> UpdateView {
    updater.view()
}

/// Looks for the manifest now.
#[tauri::command]
pub(crate) fn update_check(updater: State<'_, Arc<Updater>>) -> UpdateView {
    updater.look(true);
    updater.view()
}

/// The person's press on the update's action: an update offered (or one that failed) fetched;
/// one ready put in place, then the app ends and starts again as the new one.
#[tauri::command]
pub(crate) async fn update_app(
    app: AppHandle<Wry>,
    updater: State<'_, Arc<Updater>>,
) -> Result<UpdateView, String> {
    let updater = Arc::clone(&updater);
    let ready = matches!(updater.view().app, AppState::Ready { .. });
    let work = Arc::clone(&updater);
    let done = tauri::async_runtime::spawn_blocking(move || {
        if !ready {
            work.fetch_app();
            return Ok(None);
        }
        let again = work.apply()?;
        Ok::<_, String>(Some(again))
    })
    .await
    .map_err(|why| format!("the update's work was lost: {why}"))??;
    if let Some(again) = done {
        again.start()?;
        app.exit(0);
    }
    Ok(updater.view())
}
