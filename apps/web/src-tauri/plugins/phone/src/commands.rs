//! Android only: the page's commands the plugin answers (`plugin:localix-phone|…`). The page's own few
//! secrets (an account's refresh token) are read and written here (`kept_read`, `kept_write`,
//! `crate::kept`); the app's update, the downloads, the notices, what another app shared and the
//! last chats are each a module's.
//!
//! Every command is `async`, so none runs on the main thread, where the Kotlin side answers.

use tauri::{AppHandle, Manager as _, Wry};

use crate::bridge;

type Answer<T> = Result<T, String>;

/// Where the page's kept secrets live: the app's private files (`crate::kept`).
fn kept_path(app: &AppHandle<Wry>) -> Answer<std::path::PathBuf> {
    let paths = app
        .state::<bridge::Bridge<Wry>>()
        .paths()
        .map_err(|error| error.to_string())?;
    Ok(std::path::Path::new(&paths.files).join(crate::kept::FILE))
}

/// The Android Keystore's key, as the kept file seals and opens with it (`KeptSeal.kt`).
struct Keystore(AppHandle<Wry>);

impl crate::kept::Seal for Keystore {
    fn seal(&self, plain: &str) -> std::io::Result<String> {
        let bridge = self.0.state::<bridge::Bridge<Wry>>();
        bridge.seal(plain).map_err(std::io::Error::other)
    }

    fn open(&self, sealed: &str) -> std::io::Result<String> {
        let bridge = self.0.state::<bridge::Bridge<Wry>>();
        bridge.open(sealed).map_err(std::io::Error::other)
    }
}

/// Everything the page keeps with the shell, read once as it starts.
#[tauri::command]
async fn kept_read(app: AppHandle<Wry>) -> Answer<std::collections::BTreeMap<String, String>> {
    let path = kept_path(&app)?;
    let keys = Keystore(app);
    tauri::async_runtime::spawn_blocking(move || crate::kept::read(&path, &keys))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// Keeps `value` under `name` for the page, or forgets the name (no value).
#[tauri::command]
async fn kept_write(app: AppHandle<Wry>, name: String, value: Option<String>) -> Answer<()> {
    let path = kept_path(&app)?;
    let keys = Keystore(app);
    tauri::async_runtime::spawn_blocking(move || {
        crate::kept::write(&path, &name, value.as_deref(), &keys)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

/// Every command of the page's, for the plugin's handler: the kept secrets, the app's updates, the downloads, the notices, what another app shared and the last chats. Each is allowed
/// by its permission (`build.rs`, `permissions/default.toml`).
pub(crate) fn handler() -> impl Fn(tauri::ipc::Invoke<Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        kept_read,
        kept_write,
        crate::update::commands::update_state,
        crate::update::commands::update_check,
        crate::update::commands::update_app,
        crate::downloads::download_begin,
        crate::downloads::download_write,
        crate::downloads::download_finish,
        crate::downloads::download_abort,
        crate::downloads::download_open,
        crate::downloads::download_share,
        crate::notices::notices,
        crate::notices::working,
        crate::shared::shared,
        crate::recents::recents,
    ]
}
