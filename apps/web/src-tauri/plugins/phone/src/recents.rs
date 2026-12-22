//! The project's last chats, passed on to the menu under a long press on the app's icon
//! (`Shortcuts.kt`), each with the app's own link that opens it.

use serde::{Deserialize, Serialize};

/// A chat the icon's menu names.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Recent {
    /// The chat's id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The app's link to it (`app-links.ts`).
    pub link: String,
}

/// Shows `now` in the icon's menu, after New Session.
#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn recents(
    app: tauri::AppHandle<tauri::Wry>,
    now: Vec<Recent>,
) -> Result<(), String> {
    use tauri::Manager as _;
    tauri::async_runtime::spawn_blocking(move || {
        app.try_state::<crate::local::bridge::Bridge<tauri::Wry>>()
            .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?
            .show_recents(&now)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}
