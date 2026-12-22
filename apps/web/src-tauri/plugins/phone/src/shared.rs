//! What other apps share into this one (`SharedIn.kt`): the page takes what waits as it opens and
//! each time it is told there is more (`localix-shared`), and puts it into a new chat's field.

use serde::{Deserialize, Serialize};

/// One share, as the page reads it (`SharedIn`).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Shared {
    /// What the other app calls it, where it says.
    #[serde(default)]
    pub subject: Option<String>,
    /// The words shared.
    #[serde(default)]
    pub text: Option<String>,
    /// The files, each whole.
    pub files: Vec<File>,
    /// The files that could not be taken.
    pub missed: Vec<Missed>,
}

/// A file shared, in base64.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct File {
    /// Its name, with its ending.
    pub name: String,
    /// Its bytes.
    pub data: String,
}

/// A file that could not be taken, with why in words a person reads.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Missed {
    /// Its name.
    pub name: String,
    /// Why.
    pub why: String,
}

/// Takes what was shared and not taken yet.
#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn shared(app: tauri::AppHandle<tauri::Wry>) -> Result<Vec<Shared>, String> {
    use tauri::Manager as _;
    tauri::async_runtime::spawn_blocking(move || {
        app.try_state::<crate::local::bridge::Bridge<tauri::Wry>>()
            .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?
            .take_shared()
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::Shared;

    #[test]
    fn a_share_of_words_alone_is_read() -> Result<(), serde_json::Error> {
        let shared: Shared =
            serde_json::from_str(r#"{"text":"https://a.b","files":[],"missed":[]}"#)?;
        assert_eq!(shared.subject, None);
        assert_eq!(shared.text.as_deref(), Some("https://a.b"));
        Ok(())
    }
}
