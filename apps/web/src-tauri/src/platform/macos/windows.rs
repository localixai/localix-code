//! Several windows, as the desktop app has them (`apps/desktop/src/windows.rs`): New Window (⌘N)
//! opens the page again in another window, and a tab torn out of a window's row opens in a window
//! of its own, carried there in the address the page made (`carry`). Each window is named
//! (`w2`, `w3`…) and told its name in its address (`window=`), by which the page keeps that
//! window's tabs and panes apart (`apps/web/src/host/window-place.ts`). A new window is made from
//! the first one's configuration (`tauri.macos.conf.json`: the clear window over the dark material,
//! the system's buttons over the page's bar, a click into it while another app is in front reaching
//! the page as well as bringing it forward) and opens where it was last left (`placement.rs`), else
//! a step down and right of the window in front. The system lists the windows in the Window menu;
//! a menu item goes to the window in front alone.

use tauri::{
    AppHandle, LogicalPosition, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use super::look;
use super::placement;

/// How far a new window opens from the one in front, down and right (points).
const CASCADE: f64 = 22.0;
/// The most a carried address may be: a tab's document and its session, never more.
const CARRY_MOST: usize = 4096;

/// The first name `taken` does not hold: `w2`, `w3`…, the first window being `main`.
pub(super) fn free_name(taken: impl Fn(&str) -> bool) -> String {
    (2_u32..)
        .map(|n| format!("w{n}"))
        .find(|name| !taken(name))
        .unwrap_or_else(|| "w0".into())
}

/// Whether `carry` is an address part the page made: `carry=` and URL-encoded text alone, so
/// nothing but what the page carried reaches the new window's address.
pub(super) fn carry_fits(carry: &str) -> bool {
    carry.is_empty()
        || (carry.len() <= CARRY_MOST
            && carry.strip_prefix("carry=").is_some_and(|text| {
                text.chars()
                    .all(|c| c.is_ascii_alphanumeric() || "%-._~!*'()".contains(c))
            }))
}

/// The page's address in the window named `name`, with what it carries.
pub(super) fn address(name: &str, carry: &str) -> String {
    if carry.is_empty() {
        format!("index.html?window={name}")
    } else {
        format!("index.html?window={name}&{carry}")
    }
}

/// The app's windows a person has; the card over other apps (`crate::spot`) is none of them.
pub(super) fn all(app: &AppHandle) -> impl Iterator<Item = WebviewWindow> + use<> {
    let windows = app.webview_windows().into_values();
    windows.filter(|window| window.label() != crate::spot::CARD)
}

/// The window in front, if one of the app's is.
pub(super) fn in_front(app: &AppHandle) -> Option<WebviewWindow> {
    all(app).find(|window| window.is_focused().unwrap_or(false))
}

/// The app's first window, else any it has.
pub(super) fn first(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main").or_else(|| all(app).next())
}

/// Where a new window opens: a step from the one in front, where one is.
fn cascaded(app: &AppHandle) -> Option<LogicalPosition<f64>> {
    let front = in_front(app)?;
    let scale = front.scale_factor().ok()?;
    let at = front.outer_position().ok()?.to_logical::<f64>(scale);
    Some(LogicalPosition::new(at.x + CASCADE, at.y + CASCADE))
}

/// Opens another window of the page, with `carry` (a tab torn out) in its address and the
/// appearance of `window`, whose page asks; answers its name.
#[tauri::command]
pub(crate) async fn window_new(
    app: AppHandle,
    window: WebviewWindow,
    carry: String,
) -> Result<String, String> {
    if !carry_fits(&carry) {
        return Err("what a window carries is the page's address part alone".into());
    }
    let name = free_name(|name| app.get_webview_window(name).is_some());
    let is_light = matches!(window.theme(), Ok(Theme::Light));
    let theme = if is_light { Theme::Light } else { Theme::Dark };
    let windows = &app.config().app.windows;
    let main = windows.iter().find(|window| window.label == "main");
    let mut config = (main.cloned()).ok_or("the app's window has no configuration")?;
    config.label.clone_from(&name);
    config.url = WebviewUrl::App(address(&name, &carry).into());
    let mut made = WebviewWindowBuilder::from_config(&app, &config)
        .map_err(|why| why.to_string())?
        .theme(Some(theme))
        .effects(look::effects(is_light));
    if let Some(kept) = placement::recalled(&app, &name) {
        made = made
            .inner_size(kept.width, kept.height)
            .position(kept.x, kept.y);
    } else if let Some(at) = cascaded(&app) {
        made = made.position(at.x, at.y);
    }
    made.build().map_err(|why| why.to_string())?;
    Ok(name)
}

#[cfg(test)]
#[path = "windows_tests.rs"]
mod tests;
