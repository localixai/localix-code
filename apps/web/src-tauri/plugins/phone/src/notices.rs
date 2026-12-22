//! Android native notices (`Notices.kt`): receives the page's active waiting notices, delegates
//! channel creation, posting while away, grouping, and automatic retraction to Kotlin, and routes
//! notification taps back to the page's `"notice"` event so `eventFired(key)` navigates directly.
//! An answer given on a notification's own button comes back as `"notice-answer"`. What the agents
//! do now is passed on too, for the notification shown while the person is away.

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
    /// What the person may answer on the notification itself (`allow`, `refuse`, `pick`, `reply`).
    #[serde(default)]
    pub answers: Vec<String>,
    /// A question's choices, a button each.
    #[serde(default)]
    pub picks: Vec<Pick>,
    /// The question the notice shows, given back with its answer.
    #[serde(default)]
    pub ask: Option<String>,
}

/// One choice of a question (`NoticePick`).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Pick {
    /// What is given back as the answer.
    pub value: String,
    /// The button's words.
    pub label: String,
}

/// What the agents do now, as the page tells it (`WorkNow`).
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct Work {
    /// The chat at work, or how many are.
    pub title: String,
    /// The step it is on, or where it works.
    pub detail: String,
    /// The plan's steps, where the one chat keeps a plan.
    pub steps: Option<Steps>,
}

/// How far a plan has come.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
pub struct Steps {
    /// The steps done.
    pub done: u32,
    /// All of them.
    pub all: u32,
}

/// The most steps drawn: a longer plan is drawn to this scale, as the system draws few segments.
const MOST_STEPS: u32 = 12;

/// The steps as they are drawn: none past [`MOST_STEPS`], never full before the last is done.
pub fn drawn(steps: Steps) -> Steps {
    if steps.all <= MOST_STEPS {
        return steps;
    }
    let scaled = steps.done.min(steps.all) * MOST_STEPS / steps.all;
    Steps {
        done: scaled,
        all: MOST_STEPS,
    }
}

/// An answer given on a notice, as the page hears it (`NoticePress`).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Answered {
    key: String,
    answer: String,
    ask: Option<String>,
    text: Option<String>,
}

/// The answer in a Kotlin channel payload; none where the notice itself was pressed.
pub fn answered(payload: &serde_json::Value) -> Option<Answered> {
    let text = |name: &str| {
        payload
            .get(name)
            .and_then(serde_json::Value::as_str)
            .map(str::to_owned)
    };
    Some(Answered {
        key: tap_key(payload)?,
        answer: text("answer")?,
        ask: text("ask"),
        text: text("text"),
    })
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
    use tauri::ipc::{Channel, InvokeResponseBody};
    use tauri::{AppHandle, Emitter as _, Wry};

    use super::{Notice, answered, tap_key};
    use crate::local::bridge::{Bridge, BridgeError};

    /// Syncs `now`, then gives Kotlin a channel for the presses where it has none: at the first
    /// sync, and at the first after the activity was made anew. A press that waited goes out then;
    /// a channel that was not taken is given again at the next sync.
    pub(super) fn sync(
        app: AppHandle<Wry>,
        bridge: &Bridge<Wry>,
        now: &[Notice],
    ) -> Result<(), BridgeError> {
        if !bridge.sync_notices(now)? {
            drop(bridge.listen_notices(presses(app)));
        }
        Ok(())
    }

    /// A channel that tells the page each press on a notice, or the answer given on it.
    fn presses(app: AppHandle<Wry>) -> Channel<serde_json::Value> {
        Channel::new(move |body| {
            let value = match body {
                InvokeResponseBody::Json(raw) => {
                    serde_json::from_str::<serde_json::Value>(&raw).ok()
                }
                InvokeResponseBody::Raw(_) => None,
            };
            let Some(value) = value else { return Ok(()) };
            if let Some(answer) = answered(&value) {
                drop(app.emit_to("main", "notice-answer", answer));
            } else if let Some(key) = tap_key(&value) {
                drop(app.emit_to("main", "notice", key));
            }
            Ok(())
        })
    }
}

#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn notices(
    app: tauri::AppHandle<tauri::Wry>,
    now: Vec<Notice>,
) -> Result<(), String> {
    let told = app.clone();
    crate::local::bridge::run(app, move |bridge| android::sync(told, bridge, &now)).await
}

/// Takes what the agents do now, shown while the person is away.
#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn working(
    app: tauri::AppHandle<tauri::Wry>,
    now: Option<Work>,
) -> Result<(), String> {
    crate::local::bridge::run(app, move |bridge| bridge.work(now.as_ref())).await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Notice, Steps, Work, answered, drawn, tap_key};

    #[test]
    fn an_answer_is_read_whole_and_a_press_alone_is_none() {
        let told = answered(&json!({ "key": "chat:s1:ask", "answer": "allow", "ask": "t1" }));
        let told = serde_json::to_value(told).unwrap_or_default();
        assert_eq!(
            told,
            json!({ "key": "chat:s1:ask", "answer": "allow", "ask": "t1", "text": null })
        );
        assert_eq!(answered(&json!({ "key": "chat:s1:ask" })), None);
        assert_eq!(answered(&json!({ "answer": "allow" })), None);
    }

    #[test]
    fn what_the_agents_do_is_read_with_a_plan_and_without() -> Result<(), serde_json::Error> {
        let plain: Work =
            serde_json::from_str(r#"{"title":"Cart","detail":"Working","steps":null}"#)?;
        assert_eq!(plain.steps, None);
        let planned: Work = serde_json::from_str(
            r#"{"title":"Cart","detail":"Tests","steps":{"done":1,"all":3}}"#,
        )?;
        assert_eq!(planned.steps, Some(Steps { done: 1, all: 3 }));
        Ok(())
    }

    #[test]
    fn a_long_plan_is_drawn_to_scale_and_is_full_only_when_done() {
        let of = |done, all| {
            let Steps { done, all } = drawn(Steps { done, all });
            (done, all)
        };
        assert_eq!(of(2, 5), (2, 5));
        assert_eq!(of(39, 40), (11, 12));
        assert_eq!(of(40, 40), (12, 12));
        assert_eq!(of(0, 40), (0, 12));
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
