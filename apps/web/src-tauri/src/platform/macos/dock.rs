//! The menu of the app's icon in the Dock: New Session, then the last chats of the project in the
//! window in front, as its page tells them (`followRecents`, `packages/ui` `recent-chats.ts`). A
//! row picked brings the windows back as the icon does (`presence.rs`) and is told to the window
//! whose chats they are, as an item of the menu bar is (`menu` event).

use std::sync::{Mutex, PoisonError};

use localix_macos::dock::{self, Row};
use serde::Deserialize;
use tauri::{AppHandle, Emitter as _, Manager as _, Wry};

use super::{menu, presence};

/// The shortcut table's New Session (`key-table.ts`), as the table titles it.
pub(super) const NEW: (&str, &str) = ("new-work-session", "New Session");
/// What a chat's row fires, before its id.
const CHAT: &str = "chat:";
/// The longest title a row shows; the Dock would draw it as wide as it is.
const TITLE: usize = 48;

/// One of the last chats.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct Recent {
    id: String,
    title: String,
}

/// The window whose chats the menu names.
#[derive(Default)]
pub(crate) struct Told(Mutex<Option<String>>);

/// `title` cut to what a row shows.
fn cut(title: &str) -> String {
    if title.chars().count() <= TITLE {
        return title.to_owned();
    }
    let short: String = title.chars().take(TITLE - 1).collect();
    format!("{}…", short.trim_end())
}

/// The menu's rows: New Session, then the chats, a line between.
fn rows(chats: &[Recent]) -> [Vec<Row>; 2] {
    let (id, title) = NEW;
    let new = Row {
        id: id.to_owned(),
        title: title.to_owned(),
    };
    let chats = chats
        .iter()
        .map(|chat| Row {
            id: format!("{CHAT}{}", chat.id),
            title: cut(&chat.title),
        })
        .collect();
    [vec![new], chats]
}

/// The menu from the app's start, before a page told its chats: New Session alone.
pub(super) fn install(app: &AppHandle) {
    let heard = app.clone();
    if !dock::follow_dock(Box::new(move |id| picked(&heard, &id))) {
        eprintln!("Localix Code: the Dock's menu could not be set");
        return;
    }
    dock::show(&rows(&[]));
}

/// A row picked: the window its chats are of comes in front and does it.
pub(super) fn picked(app: &AppHandle, id: &str) {
    presence::reopened(app);
    let told = app.state::<Told>();
    let label = told.0.lock().unwrap_or_else(PoisonError::into_inner);
    let windows = app.webview_windows();
    let target = label
        .as_deref()
        .and_then(|label| windows.get(label))
        .or_else(|| windows.get("main"))
        .or_else(|| windows.values().next());
    let Some(target) = target else { return };
    let done = target
        .set_focus()
        .and_then(|()| app.emit_to(target.label(), menu::FIRED, id));
    if let Err(why) = done {
        eprintln!("Localix Code: the Dock's {id} was not told to the page: {why}");
    }
}

/// The chats of the window in front, for the menu; another window's page tells its own as it comes
/// in front.
#[tauri::command]
pub(crate) fn recents(
    app: AppHandle,
    window: tauri::Window<Wry>,
    told: tauri::State<'_, Told>,
    now: Vec<Recent>,
) -> Result<(), String> {
    let mut label = told.0.lock().unwrap_or_else(PoisonError::into_inner);
    let mine = label.as_deref().is_none_or(|label| label == window.label());
    if !mine && !window.is_focused().unwrap_or(true) {
        return Ok(());
    }
    *label = Some(window.label().to_owned());
    drop(label);
    app.run_on_main_thread(move || dock::show(&rows(&now)))
        .map_err(|why| why.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_session_comes_first_and_the_chats_after_a_line() {
        let chats = [Recent {
            id: "s1".into(),
            title: "Fix the cart".into(),
        }];
        let [new, chats] = rows(&chats);
        assert_eq!(new[0].id, "new-work-session");
        assert_eq!(chats[0].id, "chat:s1");
        assert_eq!(chats[0].title, "Fix the cart");
    }

    #[test]
    fn a_long_title_is_cut_by_letters_not_bytes() {
        let long = "я".repeat(80);
        let short = cut(&long);
        assert_eq!(short.chars().count(), TITLE);
        assert!(short.ends_with('…'));
        assert_eq!(cut("short"), "short");
    }
}
