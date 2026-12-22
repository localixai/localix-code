//! What waits for the person, said outside the window on macOS (docs/ui.md "Menus, suggestions and
//! notices"): while they are in another app, each new thing the Event Center lists as wanting
//! them is a notice of the system's, with no sound, taken back by its key once it no longer
//! waits; the Dock counts what waits. The page tells the whole list each time it changes
//! (`notices`), read from the center's one list, so the notices and the Dock never disagree with
//! it. A notice is only posted by the app's bundle, as the system gives notices to an app it can
//! name; run outside one, the Dock's count alone is kept. A press on a notice leads to its event
//! (`follow`); an answer given on its buttons (`notice_answers.rs`) goes to the page with the
//! window left where it is.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSArray, NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNUserNotificationCenter,
};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use super::notice_answers::{self, Answered, Buttons, Pick};

/// One thing that waits for the person, as the page tells it.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct Notice {
    /// The event's key: the same thing saying the same, so it is posted once and taken back by it.
    key: String,
    title: String,
    body: String,
    /// Optional notice category (`ask`, `reply`, `error`, `terminal`, `access`).
    #[serde(default)]
    category: Option<String>,
    /// Optional grouping identifier so notices from the same chat or terminal stack together.
    #[serde(default)]
    group: Option<String>,
    /// What the person may answer on the notice itself (`notice_answers.rs`).
    #[serde(default)]
    answers: Vec<String>,
    /// A question's choices, a button each.
    #[serde(default)]
    picks: Vec<Pick>,
    /// The question it shows, given back with its answer.
    #[serde(default)]
    ask: Option<String>,
}

/// What a notice said when it was last told: a change of it is news under the same key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Said {
    body: String,
    ask: Option<String>,
    buttons: Buttons,
}

/// The notices one window listed, by key.
pub(super) type Listed = HashMap<String, Said>;

impl Notice {
    fn buttons(&self) -> Buttons {
        Buttons::of(&self.answers, &self.picks)
    }

    fn said(&self) -> Said {
        Said {
            body: self.body.clone(),
            ask: self.ask.clone(),
            buttons: self.buttons(),
        }
    }
}

/// What each window's page told last (by the window's label), and whether the system was
/// asked to allow notices yet. Each window tells its own list; what is posted, taken back and
/// counted is what any window lists, so one window's list never takes back another's notice.
#[derive(Debug, Default)]
pub(crate) struct Told {
    listed: Mutex<HashMap<String, Listed>>,
    asked: Mutex<bool>,
}

/// Every notice any window lists.
pub(super) fn all(held: &HashMap<String, Listed>) -> Listed {
    held.values()
        .flatten()
        .map(|(key, said)| (key.clone(), said.clone()))
        .collect()
}

/// The window a press on notice `key` goes to: the one in front when it lists the key, else the
/// first (by label) that lists it; none when no window lists it.
pub(super) fn owner(
    held: &HashMap<String, Listed>,
    key: &str,
    front: Option<&str>,
) -> Option<String> {
    let lists = |label: &str| held.get(label).is_some_and(|keys| keys.contains_key(key));
    if let Some(front) = front.filter(|front| lists(front)) {
        return Some(front.to_owned());
    }
    let mut listing: Vec<&String> = held.keys().filter(|label| lists(label)).collect();
    listing.sort();
    listing.first().map(|label| (*label).clone())
}

/// What the list's change does outside the window: the notices to post and the keys to take back.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Change<'a> {
    pub(super) post: Vec<&'a Notice>,
    pub(super) take: Vec<String>,
}

/// The change from `before` to `now`: what is new is posted only while the person is `away` (in
/// another app), a notice that says something else under its key too, and what no longer waits is
/// taken back. A thing that came while they looked is
/// known from then on, so coming back later posts nothing old.
pub(super) fn change<'a>(before: &Listed, now: &'a [Notice], away: bool) -> Change<'a> {
    let keys: HashSet<&str> = now.iter().map(|notice| notice.key.as_str()).collect();
    let post = match away {
        true => now
            .iter()
            .filter(|notice| before.get(&notice.key) != Some(&notice.said()))
            .collect(),
        false => vec![],
    };
    let mut take: Vec<String> = before
        .keys()
        .filter(|key| !keys.contains(key.as_str()))
        .cloned()
        .collect();
    take.sort();
    Change { post, take }
}

/// The system's notification center, where the app runs as its bundle; none outside one.
fn center() -> Option<objc2::rc::Retained<UNUserNotificationCenter>> {
    NSBundle::mainBundle().bundleIdentifier()?;
    Some(UNUserNotificationCenter::currentNotificationCenter())
}

/// Asks the system once to let the app show notices and count on its Dock icon (no sound): an app
/// the system gives notices to shows a count only where the person allows badges too.
fn ask_once(center: &UNUserNotificationCenter, told: &Told) {
    let Ok(mut asked) = told.asked.lock() else {
        return;
    };
    if *asked {
        return;
    }
    *asked = true;
    let answered = RcBlock::new(|allowed: Bool, _error: *mut NSError| {
        if !allowed.as_bool() {
            eprintln!("notices are not allowed: the person said no, or the app is not signed");
        }
    });
    center.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Badge,
        &answered,
    );
}

fn post(center: &UNUserNotificationCenter, notice: &Notice) {
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&notice.title));
    content.setBody(&NSString::from_str(&notice.body));
    if let Some(group) = notice.group.as_deref().filter(|value| !value.is_empty()) {
        content.setThreadIdentifier(&NSString::from_str(group));
    }
    if let Some(category) = notice
        .buttons()
        .category()
        .or_else(|| notice.category.clone())
    {
        content.setCategoryIdentifier(&NSString::from_str(&category));
    }
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&notice.key),
        &content,
        None,
    );
    let added = RcBlock::new(|error: *mut NSError| {
        if !error.is_null() {
            eprintln!("a notice was not shown: the system refused it");
        }
    });
    center.addNotificationRequest_withCompletionHandler(&request, Some(&added));
}

fn take(center: &UNUserNotificationCenter, keys: &[String]) {
    if keys.is_empty() {
        return;
    }
    let ids: Vec<objc2::rc::Retained<NSString>> =
        keys.iter().map(|key| NSString::from_str(key)).collect();
    center.removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&ids));
}

/// A press on one of the app's notices brings the window in front and tells the page its key
/// (`notice`), which leads to the event as the Event Center's row does. Set as the app starts.
pub(super) fn follow(app: &AppHandle) {
    let Some(center) = center() else {
        return;
    };
    // What an earlier run of the app left in Notification Center no longer says what waits: the
    // page tells the list anew, and what still waits is posted again while the person is away.
    center.removeAllDeliveredNotifications();
    let app = app.clone();
    localix_macos::follow_clicks(
        &center,
        Box::new(move |press| {
            let key = press.key;
            // The window whose page listed it (the one in front first), else the first window.
            let front = super::windows::in_front(&app).map(|window| window.label().to_owned());
            let told = app.state::<Told>();
            let label = (told.listed.lock().ok())
                .and_then(|held| owner(&held, &key, front.as_deref()))
                .or_else(|| {
                    let windows = app.webview_windows();
                    windows
                        .get("main")
                        .or_else(|| windows.values().next())
                        .map(|window| window.label().to_owned())
                });
            let Some(label) = label else {
                return;
            };
            if let Some((answer, picked)) = notice_answers::answer(&press.action) {
                let answer = Answered {
                    ask: taken(&told, &key).and_then(|said| said.ask),
                    key,
                    answer,
                    text: picked.or(press.text),
                };
                if let Err(error) = app.emit_to(label.as_str(), "notice-answer", answer) {
                    eprintln!("a notice's answer was not told to the page: {error}");
                }
                return;
            }
            let _ = app.show();
            if let Some(window) = app.get_webview_window(&label) {
                let _ = window.unminimize();
                let shown = window.show().and_then(|()| window.set_focus());
                if let Err(error) = shown {
                    eprintln!("the window was not brought in front for a notice: {error}");
                }
            }
            if let Err(error) = app.emit_to(label.as_str(), "notice", key) {
                eprintln!("a notice's press was not told to the page: {error}");
            }
        }),
    );
}

/// Takes notice `key` off every window's list, as the person answered it: the system took it off the
/// screen, and what the page still tells under this key is news again.
fn taken(told: &Told, key: &str) -> Option<Said> {
    let mut held = told.listed.lock().ok()?;
    held.values_mut()
        .filter_map(|listed| listed.remove(key))
        .last()
}

/// The page tells everything that waits for the person now.
#[tauri::command]
pub(crate) fn notices(window: WebviewWindow, told: State<'_, Told>, now: Vec<Notice>) {
    let center = center();
    // Asked as soon as something waits, so the Dock may count it before any notice is posted.
    if let Some(center) = center.as_deref().filter(|_| !now.is_empty()) {
        ask_once(center, &told);
    }
    // Away is out of the app: no window of it in front, not only this one.
    let app = window.app_handle();
    let away = (app.webview_windows().values()).all(|each| !each.is_focused().unwrap_or(false));
    let Ok(mut held) = told.listed.lock() else {
        return;
    };
    let before = all(&held);
    held.insert(
        window.label().to_owned(),
        now.iter()
            .map(|notice| (notice.key.clone(), notice.said()))
            .collect(),
    );
    let after = all(&held);
    let made = change(&before, &now, away);
    let gone: Vec<String> = made
        .take
        .into_iter()
        .filter(|key| !after.contains_key(key))
        .collect();
    if let Some(center) = center.as_deref() {
        notice_answers::tell(center, after.values().map(|said| &said.buttons));
        made.post.iter().for_each(|notice| post(center, notice));
        take(center, &gone);
    }
    let count = i64::try_from(after.len()).ok().filter(|count| *count > 0);
    if let Err(error) = window.set_badge_count(count) {
        eprintln!("the Dock's count was not set: {error}");
    }
}

/// A window closed: its list goes, and what no other window lists is taken back.
pub(super) fn forget(app: &AppHandle, label: &str) {
    let told = app.state::<Told>();
    let Ok(mut held) = told.listed.lock() else {
        return;
    };
    let Some(mine) = held.remove(label) else {
        return;
    };
    let after = all(&held);
    let mut gone: Vec<String> = mine
        .into_keys()
        .filter(|key| !after.contains_key(key))
        .collect();
    gone.sort();
    if let Some(center) = center() {
        take(&center, &gone);
    }
    let count = i64::try_from(after.len()).ok().filter(|count| *count > 0);
    if let Some(window) = app
        .webview_windows()
        .into_values()
        .find(|each| each.label() != label)
        .or_else(|| app.webview_windows().into_values().next())
        && let Err(error) = window.set_badge_count(count)
    {
        eprintln!("the Dock's count was not updated after closing {label}: {error}");
    }
}

#[cfg(test)]
#[path = "notices_tests.rs"]
mod tests;
