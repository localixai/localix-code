//! The menu bar's greyed items: the page says which of its table's items do nothing now
//! (`menuOff`, `packages/ui` `menu-off.ts`), and each of the page's items is made able or not by
//! it, a row of places (`tab-place:3`) by its shortcut's id. The app's own items (Check for
//! Updates…, Buy Us a Coffee), those of its table the shell does (Minimize, Quit) and the system's
//! are never the page's to grey.

use tauri::menu::{MenuItemKind, Submenu};
use tauri::{AppHandle, Wry};

/// The shortcut an item of the page's fires: its id, a row's place left off.
pub(super) fn shortcut_of(item: &str) -> &str {
    item.split_once(':').map_or(item, |(id, _)| id)
}

/// Whether item `item` is able, with the page's items `off` doing nothing now. The items the
/// shell does itself (Minimize, Quit) are never the page's to grey.
pub(super) fn able(item: &str, off: &[String]) -> bool {
    super::menu::SHELL_OWN.contains(&item) || !off.iter().any(|id| id == shortcut_of(item))
}

/// Each item of `menu` (and of the menus in it) made able or not by `off`.
fn grey(menu: &Submenu<Wry>, off: &[String]) -> tauri::Result<()> {
    for item in menu.items()? {
        match item {
            MenuItemKind::MenuItem(item) => item.set_enabled(able(item.id().as_ref(), off))?,
            MenuItemKind::Submenu(inner) => grey(&inner, off)?,
            _ => {}
        }
    }
    Ok(())
}

/// The page's items that do nothing now, greyed in the bar; the rest made able again.
#[tauri::command]
pub(crate) fn menu_off(
    app: AppHandle,
    window: tauri::Window,
    off: Vec<String>,
) -> Result<(), String> {
    // The bar is the window in front's: another window's page tells it as it comes in front.
    if !window.is_focused().unwrap_or(true) {
        return Ok(());
    }
    let Some(bar) = app.menu() else {
        return Ok(());
    };
    let items = bar.items().map_err(|why| why.to_string())?;
    for item in items {
        if let MenuItemKind::Submenu(menu) = item {
            grey(&menu, &off).map_err(|why| why.to_string())?;
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "menu_off_tests.rs"]
mod tests;
