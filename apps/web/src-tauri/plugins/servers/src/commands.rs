//! The page's commands for the servers on this phone (`plugin:localix-servers|*`). A person taps
//! once and a server is set up in the app's own storage; the page asks with these and hears each
//! change as an event: `servers://changed` (a server's phase, its steps, what it holds) and
//! `servers://open` (an address a server's program asked the phone's browser to open).
//!
//! Every command is `async`, so none runs on the main thread, where the Kotlin side answers.

use std::io;
use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Manager as _, Wry};

use super::bridge::Bridge;
use super::lifecycle;
use super::manager::{Manager, ServerView};

type Answer<T> = Result<T, String>;

/// Serializes the first making of [`Manager`], so commands that come together never start two
/// watchers.
static MANAGER_INIT: Mutex<()> = Mutex::new(());

/// The servers' manager, made at the first command (the Kotlin side is up by then).
fn manager(app: &AppHandle<Wry>) -> Answer<Arc<Manager>> {
    let _guard = MANAGER_INIT.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(manager) = app.try_state::<Arc<Manager>>() {
        return Ok(Arc::clone(&manager));
    }
    let paths = app
        .try_state::<Bridge<Wry>>()
        .ok_or_else(|| "the servers' plugin is not ready yet".to_owned())?
        .paths()
        .map_err(|error| error.to_string())?;
    let made = Arc::new(Manager::new(app.clone(), paths));
    // Before any server can be kept running, so a press of Stop always has who hears it.
    lifecycle::watch_stop(&made).map_err(|error| error.to_string())?;
    app.manage(Arc::clone(&made));
    Ok(made)
}

/// Runs `work` off the async threads, since it blocks on files, processes and Kotlin.
async fn blocking<T: Send + 'static>(
    app: AppHandle<Wry>,
    work: impl FnOnce(Arc<Manager>) -> io::Result<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || {
        work(manager(&app)?).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list(app: AppHandle<Wry>) -> Answer<Vec<ServerView>> {
    blocking(app, |m| Ok(m.views())).await
}

#[tauri::command]
async fn create(app: AppHandle<Wry>, name: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::create(&m, &name)).await
}

#[tauri::command]
async fn start(app: AppHandle<Wry>, id: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::start(&m, &id)).await
}

#[tauri::command]
async fn stop(app: AppHandle<Wry>, id: String) -> Answer<()> {
    blocking(app, move |m| {
        lifecycle::stop(&m, &id);
        Ok(())
    })
    .await
}

#[tauri::command]
async fn repair(app: AppHandle<Wry>, id: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::repair(&m, &id)).await
}

#[tauri::command]
async fn rename(app: AppHandle<Wry>, id: String, name: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::rename(&m, &id, &name)).await
}

#[tauri::command]
async fn size(app: AppHandle<Wry>, id: String) -> Answer<u64> {
    blocking(app, move |m| Ok(lifecycle::size(&m, &id))).await
}

#[tauri::command]
async fn remove(app: AppHandle<Wry>, id: String) -> Answer<u64> {
    blocking(app, move |m| lifecycle::remove(&m, &id)).await
}

/// Turns remote access of a running server on or off.
#[tauri::command]
async fn remote(app: AppHandle<Wry>, id: String, on: bool) -> Answer<()> {
    blocking(app, move |m| lifecycle::remote(&m, &id, on)).await
}

/// Where the page connects to a running server.
#[derive(Serialize)]
struct Endpoint {
    port: u16,
    token: String,
}

#[tauri::command]
async fn endpoint(app: AppHandle<Wry>, id: String) -> Answer<Endpoint> {
    blocking(app, move |m| {
        lifecycle::endpoint(&m, &id).map(|(port, token)| Endpoint { port, token })
    })
    .await
}

/// Every command, for the plugin's handler. Each is allowed by its permission (`build.rs`,
/// `permissions/default.toml`).
pub(crate) fn handler() -> impl Fn(tauri::ipc::Invoke<Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        list, create, start, stop, repair, rename, size, remove, remote, endpoint
    ]
}
