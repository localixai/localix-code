//! Android only: the page's commands for streaming remote files straight into Android's
//! Downloads folder (`Downloads.kt`), opening them, and sharing them.

use tauri::{AppHandle, Wry};

use crate::local::bridge::{SavedDownload, run};

type Answer<T> = Result<T, String>;

#[tauri::command]
pub(crate) async fn download_begin(
    app: AppHandle<Wry>,
    name: String,
    mime: String,
) -> Answer<String> {
    run(app, move |bridge| bridge.download_begin(&name, &mime)).await
}

#[tauri::command]
pub(crate) async fn download_write(app: AppHandle<Wry>, id: String, data: String) -> Answer<()> {
    run(app, move |bridge| bridge.download_write(&id, &data)).await
}

#[tauri::command]
pub(crate) async fn download_finish(app: AppHandle<Wry>, id: String) -> Answer<SavedDownload> {
    run(app, move |bridge| bridge.download_finish(&id)).await
}

#[tauri::command]
pub(crate) async fn download_abort(app: AppHandle<Wry>, id: String) -> Answer<()> {
    run(app, move |bridge| bridge.download_abort(&id)).await
}

#[tauri::command]
pub(crate) async fn download_open(app: AppHandle<Wry>, uri: String, mime: String) -> Answer<()> {
    run(app, move |bridge| bridge.download_open(&uri, &mime)).await
}

#[tauri::command]
pub(crate) async fn download_share(
    app: AppHandle<Wry>,
    uri: String,
    mime: String,
    name: String,
) -> Answer<()> {
    run(app, move |bridge| bridge.download_share(&uri, &mime, &name)).await
}
