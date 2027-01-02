//! Localix Code's window and the other apps, one key apart: brought in front from any of them without popping, and left for the
//! app the person was in. And whether the keys that do that are the app's own while it is in full screen, as a game's are.

use std::sync::atomic::{AtomicBool, Ordering};

use localix_macos::{apps, card, fade, follow_space};
use tauri::{AppHandle, Manager as _, State, WebviewWindow};

use super::super::{chords, presence, windows};

/// The shortcut of the page's table (`key-table.ts`) that goes to Localix Code and back.
pub(in super::super) const KEY: &str = "open-code";

/// The keys work over an app in full screen too, until a page says otherwise.
pub(in super::super) struct Full(AtomicBool);

impl Default for Full {
    fn default() -> Self {
        Self(AtomicBool::new(true))
    }
}

/// The key is pressed: Localix Code comes in front, or, where it is, the app before it, and nothing opens over that.
pub(in super::super) fn turns(app: &AppHandle) {
    if apps::is_front() {
        return apps::give_back(Box::new(|| {}));
    }
    match super::window(app) {
        Some(window) => comes(app, &window),
        // As a press on the icon in the Dock.
        None => presence::reopened(app),
    }
}

/// `window` in front, with those that were put away.
pub(super) fn comes(app: &AppHandle, window: &WebviewWindow) {
    let all = windows::all(app).filter_map(|window| Some(window.ns_window().ok()?.addr()));
    let all: Vec<usize> = all.collect();
    fade::shows(&all, || {
        presence::reopened(app);
        if let Err(why) = window.set_focus() {
            eprintln!("the small window: it did not come in front: {why}");
        }
    });
}

/// Minds the full screens from now on. Another app in front is told of by [`super::begin`].
pub(super) fn begin(app: &AppHandle) {
    let shown = app.clone();
    follow_space(Box::new(move || minds(&shown)));
}

/// Gives the keys back to the system while the app in front has the whole screen and the person wants it so, else has them.
pub(super) fn minds(app: &AppHandle) {
    let works = app.state::<Full>().0.load(Ordering::Relaxed);
    let lent = !works && !apps::is_front() && card::is_full();
    chords::lends(app, lent);
}

/// Whether the two keys work over an app in full screen; told as each page starts too.
#[tauri::command]
pub(crate) fn small_full(app: AppHandle, state: State<'_, Full>, on: bool) {
    state.0.store(on, Ordering::Relaxed);
    minds(&app);
}
