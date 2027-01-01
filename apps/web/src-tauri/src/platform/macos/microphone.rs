//! The system's leave to hear the microphone, which it asks the person for once.

use std::sync::Mutex;

use localix_macos::microphone;

use super::keeper::held;

/// Whether the system lets the app hear the microphone: it asks the person the first time, and this waits for their word.
#[tauri::command]
pub(crate) async fn microphone_heard() -> Result<bool, String> {
    let (tell, told) = tokio::sync::oneshot::channel();
    let tell = Mutex::new(Some(tell));
    microphone::ask(Box::new(move |is| {
        if let Some(tell) = held(&tell).take() {
            // Nobody waits any more where the page is gone.
            let _ = tell.send(is);
        }
    }));
    told.await.map_err(|why| why.to_string())
}

/// Shows where the person lets the app hear it.
#[tauri::command]
pub(crate) fn microphone_settings() {
    microphone::settings();
}
