//! The windows out of sight and back, and the app's end, as the desktop app does them
//! (`apps/desktop/src/browser/presence.rs`, `nspanel.rs`). Minimize (⌘M, the shortcut table's
//! `collapse`) puts the window in front away: out of sight but still drawing, since minimized
//! into the Dock WebKit would stop its page, and a chat's or a terminal's work in it with it; with
//! no window left in sight the keys go back to the app the person was in. Only the app's icon
//! (the Dock, the Finder) brings the windows put away back: an agent's work in a window never
//! shows it or brings the app forward. Quit (⌘Q, the table's `quit`) ends the app, each window's
//! place kept first (`placement.rs`).

use tauri::{AppHandle, Manager};

use super::placement;
use super::windows::in_front;

/// The shortcut table's Minimize.
pub(super) const COLLAPSE: &str = "collapse";
/// The shortcut table's Quit.
pub(super) const QUIT: &str = "quit";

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

/// The window in front put away, its place kept; the app hidden when none is left in sight.
fn collapse(app: &AppHandle) {
    let Some(front) = in_front(app) else { return };
    placement::keep(app, std::slice::from_ref(&front));
    if let Err(why) = front.hide() {
        eprintln!("Localix Code: the window was not put away: {why}");
        return;
    }
    let shown = (app.webview_windows().values()).any(|window| window.is_visible().unwrap_or(false));
    if !shown && let Err(why) = app.hide() {
        eprintln!("Localix Code: the keys were not given back: {why}");
    }
}

/// The app's icon pressed: each window put away comes back, the first in front, while the others
/// stay where they are (a window put away is in no Window menu to be picked from). The person's
/// press alone does this.
pub(super) fn reopened(app: &AppHandle) {
    let windows = app.webview_windows();
    let mut first = None;
    for window in windows.values() {
        if window.is_visible().unwrap_or(true) {
            continue;
        }
        if let Err(why) = window.show() {
            eprintln!("Localix Code: a window put away did not come back: {why}");
            continue;
        }
        if first.is_none() || window.label() == "main" {
            first = Some(window);
        }
    }
    if let Some(Err(why)) = first.map(|window| window.set_focus()) {
        eprintln!("Localix Code: the window did not come in front: {why}");
    }
}
