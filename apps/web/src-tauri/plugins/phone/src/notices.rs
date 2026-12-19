//! Android native notices (`Notices.kt`): receives the page's active waiting notices, delegates
//! channel creation, posting while away, grouping, and automatic retraction to Kotlin, and routes
//! notification taps back to the page's `"notice"` event so `eventFired(key)` navigates directly.

use serde::{Deserialize, Serialize};

/// One waiting notice sent from the page (`WaitingNotice`).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Notice {
    /// Unique event key (`chat:<id>:ask`, `chat:<id>:reply`, `terminal:<id>:said`, ...).
    pub key: String,
    /// Short notification heading.
    pub title: String,
    /// Detail line under the heading.
    pub body: String,
    /// Optional category (`ask`, `reply`, `error`, `terminal`, `access`).
    #[serde(default)]
    pub category: Option<String>,
    /// Optional thread/group identifier so notices from the same chat stack together.
    #[serde(default)]
    pub group: Option<String>,
}

/// Maps a notice category to its Android notification channel id.
pub fn channel_of(category: Option<&str>) -> &'static str {
    match category {
        Some("ask" | "access") => "agent_questions",
        Some("terminal" | "error") => "terminals",
        _ => "agent_replies",
    }
}

/// Extracts a non-empty notice key from a Kotlin tap channel payload.
pub fn tap_key(payload: &serde_json::Value) -> Option<String> {
    payload
        .get("key")
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .map(str::to_owned)
}

#[cfg(target_os = "android")]
mod android {
    use std::sync::atomic::{AtomicBool, Ordering};

    use tauri::ipc::{Channel, InvokeResponseBody};
    use tauri::{AppHandle, Emitter as _, Manager as _, Wry};

    use super::{Notice, tap_key};
    use crate::local::bridge::Bridge;

    type Answer<T> = Result<T, String>;

    /// Tracks whether the Kotlin notification tap channel has been wired for this app lifetime.
    #[derive(Default)]
    pub(crate) struct NoticeListener(AtomicBool);

    impl NoticeListener {
        fn clear(&self) {
            self.0.store(false, Ordering::Release);
        }
    }

    fn clear_listening(app: &AppHandle<Wry>) {
        if let Some(state) = app.try_state::<NoticeListener>() {
            state.clear();
        }
    }

    fn ensure_listening(app: &AppHandle<Wry>, bridge: &Bridge<Wry>) {
        let Some(state) = app.try_state::<NoticeListener>() else {
            return;
        };
        if state.0.swap(true, Ordering::AcqRel) {
            return;
        }
        let target = app.clone();
        let channel = Channel::new(move |body| {
            let value = match body {
                InvokeResponseBody::Json(raw) => {
                    serde_json::from_str::<serde_json::Value>(&raw).ok()
                }
                InvokeResponseBody::Raw(_) => None,
            };
            if let Some(key) = value.as_ref().and_then(tap_key) {
                drop(target.emit_to("main", "notice", key));
            }
            Ok(())
        });
        if bridge.listen_notices(channel).is_err() {
            state.clear();
        }
    }

    pub(crate) fn sync(app: &AppHandle<Wry>, now: &[Notice]) -> Answer<()> {
        let bridge = app
            .try_state::<Bridge<Wry>>()
            .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?;
        ensure_listening(app, &bridge);
        match bridge.sync_notices(now) {
            Ok(listening) => {
                if !listening {
                    // The activity was recreated and detached its previous channel: re-wire now.
                    clear_listening(app);
                    ensure_listening(app, &bridge);
                }
                Ok(())
            }
            Err(error) => {
                clear_listening(app);
                Err(error.to_string())
            }
        }
    }
}

#[cfg(target_os = "android")]
pub(crate) use android::NoticeListener;

#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn notices(
    app: tauri::AppHandle<tauri::Wry>,
    now: Vec<Notice>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || android::sync(&app, &now))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Notice, channel_of, tap_key};

    #[test]
    fn maps_categories_to_android_channels() {
        assert_eq!(channel_of(Some("ask")), "agent_questions");
        assert_eq!(channel_of(Some("access")), "agent_questions");
        assert_eq!(channel_of(Some("terminal")), "terminals");
        assert_eq!(channel_of(Some("error")), "terminals");
        assert_eq!(channel_of(Some("reply")), "agent_replies");
        assert_eq!(channel_of(None), "agent_replies");
    }

    #[test]
    fn deserializes_notice_with_and_without_optional_fields() -> Result<(), serde_json::Error> {
        let minimal: Notice =
            serde_json::from_str(r#"{"key":"chat:s1:ask","title":"Cart","body":"Asks"}"#)?;
        assert_eq!(minimal.category, None);
        assert_eq!(minimal.group, None);

        let full: Notice = serde_json::from_str(
            r#"{"key":"chat:s1:reply","title":"Cart","body":"Finished","category":"reply","group":"chat:s1"}"#,
        )?;
        assert_eq!(full.category.as_deref(), Some("reply"));
        assert_eq!(full.group.as_deref(), Some("chat:s1"));
        Ok(())
    }

    #[test]
    fn extracts_non_empty_tap_key() {
        assert_eq!(
            tap_key(&json!({ "key": "chat:s1:reply" })).as_deref(),
            Some("chat:s1:reply")
        );
        assert_eq!(tap_key(&json!({ "key": "   " })), None);
        assert_eq!(tap_key(&json!({})), None);
    }
}
