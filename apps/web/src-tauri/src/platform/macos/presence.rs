//! The windows out of sight and back, and the app's end, as the desktop app does them
//! (`apps/desktop/src/browser/presence.rs`, `nspanel.rs`). Minimize (⌘M, the shortcut table's
//! `collapse`) puts the window in front away: out of sight but still drawing, since minimized
//! into the Dock WebKit would stop its page, and a chat's or a terminal's work in it with it; with
//! no window left in sight the keys go back to the app the person was in. The last window's close
//! button (and Close Window) puts it away the same way, as a Mac app stays open with no window: its
//! chats still tell of their questions, and the icon's menu and the key of any app still answer. A
//! window in full screen leaves it first. Only the app's icon
//! (the Dock, the Finder) brings the windows put away back: an agent's work in a window never
//! shows it or brings the app forward, and so does the app's own link that opens a place in it
//! (`ai.localix.code://settings/…`, a browser's Open Localix Code), which the person pressed: the
//! page shows the place (`app-links.ts`). Quit (⌘Q, the table's `quit`) ends the app, each
//! window's place kept first (`placement.rs`).

use std::collections::HashSet;
use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, CloseRequestApi, Emitter as _, Manager, Url, WebviewWindow};

use super::placement;
use super::windows::in_front;

/// The shortcut table's Minimize.
pub(super) const COLLAPSE: &str = "collapse";
/// The shortcut table's Quit.
pub(super) const QUIT: &str = "quit";

/// The app's scheme, which a sign-in also comes back by (`tauri.macos.conf.json`).
const SCHEME: &str = "ai.localix.code";
/// The first part of the app's own links that open a place in its window.
const PLACE: &str = "settings";

/// Whether `url` is the app's own link to a place in its window, not a sign-in coming back.
pub(super) fn opens_place(url: &Url) -> bool {
    url.scheme() == SCHEME && url.host_str() == Some(PLACE)
}

/// The app opened by `urls`: a link to a place in it brings the windows put away back and the
/// first window in front, where its page shows the place. Any other address (a sign-in coming
/// back) moves no window.
pub(super) fn opened(app: &AppHandle, urls: &[Url]) {
    if !urls.iter().any(opens_place) {
        return;
    }
    reopened(app);
    let windows = app.webview_windows();
    let Some(target) = windows.get("main").or_else(|| windows.values().next()) else {
        return;
    };
    let _ = target.unminimize();
    if let Err(why) = target.show().and_then(|()| target.set_focus()) {
        eprintln!("Localix Code: the window did not come in front: {why}");
    }
}

/// Does the shell's own item `id`; answers whether it was one of them.
pub(super) fn fired(app: &AppHandle, id: &str) -> bool {
    match id {
        COLLAPSE => {
            collapse(app);
            true
        }
        QUIT => {
            placement::keep_all(app);
            app.exit(0);
            true
        }
        _ => false,
    }
}

/// The windows to be put away once they are out of full screen, by their names.
#[derive(Default)]
pub(super) struct Leaving(Mutex<HashSet<String>>);

/// The window in front put away.
fn collapse(app: &AppHandle) {
    if let Some(front) = in_front(app) {
        put_away(app, &front);
    }
}

/// The window named `label` asked to close: the app's last one is put away instead, and a window
/// with others beside it closes.
pub(super) fn closing(app: &AppHandle, label: &str, api: &CloseRequestApi) {
    let windows = app.webview_windows();
    if windows.len() > 1 {
        return;
    }
    let Some(window) = windows.get(label) else {
        return;
    };
    api.prevent_close();
    put_away(app, window);
}

/// `window` out of sight, its place kept; the app hidden when none is left in sight. Hidden while
/// in full screen, a window would leave its empty space behind, so it leaves that first and is put
/// away by [`left_full_screen`].
fn put_away(app: &AppHandle, window: &WebviewWindow) {
    if window.is_fullscreen().unwrap_or(false) {
        leaving(app, |names| names.insert(window.label().to_owned()));
        if let Err(why) = window.set_fullscreen(false) {
            leaving(app, |names| names.remove(window.label()));
            eprintln!("Localix Code: the window did not leave full screen: {why}");
        }
        return;
    }
    placement::keep(app, std::slice::from_ref(window));
    if let Err(why) = window.hide() {
        eprintln!("Localix Code: the window was not put away: {why}");
        return;
    }
    let shown = (app.webview_windows().values()).any(|window| window.is_visible().unwrap_or(false));
    if !shown && let Err(why) = app.hide() {
        eprintln!("Localix Code: the keys were not given back: {why}");
    }
}

/// Changes the names of the windows leaving full screen to be put away.
fn leaving<T>(app: &AppHandle, change: impl FnOnce(&mut HashSet<String>) -> T) -> T {
    let state = app.state::<Leaving>();
    let mut names = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    change(&mut names)
}

/// A window has left full screen: the ones that left it to be put away are.
pub(super) fn left_full_screen(app: &AppHandle) {
    for label in leaving(app, std::mem::take) {
        if let Some(window) = app.get_webview_window(&label) {
            put_away(app, &window);
        }
    }
}

/// The app's icon pressed: unhides the app, restores any hidden or minimized windows, focuses one,
/// and wakes every WebView so connections verify liveness after being minimized or backgrounded.
pub(super) fn reopened(app: &AppHandle) {
    let _ = app.show();
    let windows = app.webview_windows();
    let mut first = None;
    for window in windows.values() {
        let hidden = !window.is_visible().unwrap_or(true);
        let minimized = window.is_minimized().unwrap_or(false);
        if minimized && let Err(why) = window.unminimize() {
            eprintln!("Localix Code: a minimized window did not come back: {why}");
        }
        if hidden && let Err(why) = window.show() {
            eprintln!("Localix Code: a window put away did not come back: {why}");
            continue;
        }
        if (hidden || minimized) && (first.is_none() || window.label() == "main") {
            first = Some(window);
        }
    }
    if first.is_none() {
        first = windows.get("main").or_else(|| windows.values().next());
    }
    if let Some(Err(why)) = first.map(|window| window.set_focus()) {
        eprintln!("Localix Code: the window did not come in front: {why}");
    }
    let _ = app.emit("shell://wake", ());
}

#[cfg(test)]
mod tests {
    use super::*;

    type Checked = Result<(), Box<dyn std::error::Error>>;

    #[test]
    fn the_remote_access_link_opens_a_place() -> Checked {
        assert!(opens_place(&Url::parse(
            "ai.localix.code://settings/remote"
        )?));
        Ok(())
    }

    #[test]
    fn a_sign_in_coming_back_or_another_scheme_opens_none() -> Checked {
        for text in [
            "ai.localix.code://sign-in?code=1&state=2",
            "https://settings/remote",
            "ai.localix.code:settings",
        ] {
            assert!(!opens_place(&Url::parse(text)?), "{text}");
        }
        Ok(())
    }
}
