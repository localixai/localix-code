//! The app's menu bar on macOS, as the desktop app has it (`apps/desktop/src/browser/app_menu.rs`):
//! the app's own menu (About, Check for Updates…, Buy Us a Coffee, the app group's shortcuts,
//! Hide, Hide Others, Show All, Quit), Edit (the system's editing), then a menu for each other
//! group of the page's one shortcut table (`packages/ui` `key-table.ts`), each item with the
//! person's chord, and the Window menu ending with Minimize, the system's Zoom and Enter Full
//! Screen (⌃⌘F). Minimize and Quit are the table's too, with the person's chords, and the shell
//! does them itself (`presence.rs`). The page sends its groups (`menu`) as it starts and whenever a chord changes, so
//! the menus never keep a table of their own; a picked item is told to the page (`menu` event,
//! its id), which does what its key does. Buy Us a Coffee opens the lab's tip page in the
//! person's browser here.

use serde::Deserialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Wry};

use super::{menu_symbols, presence};

/// The group whose shortcuts are the app's own menu's.
const APP: &str = "Localix Code";
/// The group whose shortcuts follow the system's editing.
const EDIT: &str = "Edit";
/// The group the system's window items close.
const WINDOW: &str = "Window";
/// What Check for Updates… tells the page.
const CHECK: &str = "check-updates";
/// What Buy Us a Coffee is, and the lab's tip page it opens.
const SUPPORT: &str = "support";
const SUPPORT_URL: &str = "https://buymeacoffee.com/localix";
/// The event a picked item is told to the page by.
pub(super) const FIRED: &str = "menu";

/// One shortcut the page lists: what it fires, its title, and its chord in the table's grammar
/// (`cmd+shift+]`, a row of places `cmd+digit`), none where the person took it off.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct Asked {
    id: String,
    title: String,
    keys: Option<String>,
}

/// A group of the table, a menu of the bar.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct Group {
    title: String,
    items: Vec<Asked>,
}

/// One item as the menu holds it: its id, its title and its accelerator.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    pub(super) id: String,
    pub(super) title: String,
    pub(super) keys: Option<String>,
}

/// A chord's key as an accelerator names it: a letter, a digit, a sign, or a named key.
fn key_named(part: &str) -> Option<String> {
    let named = match part {
        "enter" => "Enter",
        "tab" => "Tab",
        "space" => "Space",
        "backspace" => "Backspace",
        "delete" => "Delete",
        "up" => "ArrowUp",
        "down" => "ArrowDown",
        "left" => "ArrowLeft",
        "right" => "ArrowRight",
        one if one.chars().count() == 1 => return Some(one.to_uppercase()),
        _ => return None,
    };
    Some(named.into())
}

/// A chord of the table (`ctrl+alt+shift+cmd+key`) as a menu's accelerator (`Ctrl+Alt+Shift+Cmd+K`);
/// none for one it cannot read.
pub(super) fn accelerator(keys: &str) -> Option<String> {
    let mut parts: Vec<&str> = keys.split('+').collect();
    let key = key_named(parts.pop()?)?;
    let mut held = Vec::with_capacity(parts.len() + 1);
    for part in parts {
        held.push(match part {
            "ctrl" => "Ctrl",
            "alt" => "Alt",
            "shift" => "Shift",
            "cmd" => "Cmd",
            _ => return None,
        });
    }
    Some(
        format!("{}+{key}", held.join("+"))
            .trim_start_matches('+')
            .to_owned(),
    )
}

/// The items one shortcut makes: one, or for a row of places (`digit`) one for each of 1…8, as
/// "Show Tab 1" firing `<id>:1`. A row the person took off makes none: a click cannot say where.
pub(super) fn entries(asked: &Asked) -> Vec<Entry> {
    let row = asked
        .keys
        .as_deref()
        .and_then(|keys| keys.strip_suffix("+digit"));
    match (row, &asked.keys) {
        (Some(held), _) => (1..=8)
            .map(|place| Entry {
                id: format!("{}:{place}", asked.id),
                title: format!("Show Tab {place}"),
                keys: accelerator(&format!("{held}+{place}")),
            })
            .collect(),
        (None, keys) => vec![Entry {
            id: asked.id.clone(),
            title: asked.title.clone(),
            keys: keys.as_deref().and_then(accelerator),
        }],
    }
}

/// The table's items the shell does itself (`presence.rs`): Minimize and Quit, each in the place
/// the system's own item would have, with the person's chord.
pub(super) const SHELL_OWN: [&str; 2] = [presence::COLLAPSE, presence::QUIT];

/// `group`'s items appended to `menu`, but those `except` names.
fn fill_but(
    app: &AppHandle,
    menu: &Submenu<Wry>,
    group: Option<&Group>,
    except: &[&str],
) -> tauri::Result<()> {
    for asked in group
        .map(|group| group.items.as_slice())
        .unwrap_or_default()
        .iter()
        .filter(|asked| !except.contains(&asked.id.as_str()))
    {
        for entry in entries(asked) {
            let item = MenuItem::with_id(app, entry.id, entry.title, true, entry.keys)?;
            menu.append(&item)?;
        }
    }
    Ok(())
}

/// `group`'s items appended to `menu`.
fn fill(app: &AppHandle, menu: &Submenu<Wry>, group: Option<&Group>) -> tauri::Result<()> {
    fill_but(app, menu, group, &[])
}

/// The group's item `id`, where the page's table has it.
fn own(group: Option<&Group>, id: &str) -> Option<Asked> {
    group?.items.iter().find(|asked| asked.id == id).cloned()
}

/// The table's item `asked` as one item of the bar, with the person's chord.
fn item_of(app: &AppHandle, asked: &Asked) -> tauri::Result<Option<MenuItem<Wry>>> {
    entries(asked)
        .into_iter()
        .next()
        .map(|entry| MenuItem::with_id(app, entry.id, entry.title, true, entry.keys))
        .transpose()
}

/// The app's own menu: About, the updates and the tip page, the app group's shortcuts, Hide, and
/// Quit last.
fn app_menu(app: &AppHandle, group: Option<&Group>) -> tauri::Result<Submenu<Wry>> {
    let menu = Submenu::new(app, APP, true)?;
    menu.append(&PredefinedMenuItem::about(
        app,
        Some("About Localix Code"),
        None,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        CHECK,
        "Check for Updates…",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        SUPPORT,
        "Buy Us a Coffee",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    fill_but(app, &menu, group, &[presence::QUIT])?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&PredefinedMenuItem::hide(app, Some("Hide Localix Code"))?)?;
    menu.append(&PredefinedMenuItem::hide_others(app, None)?)?;
    menu.append(&PredefinedMenuItem::show_all(app, None)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    match own(group, presence::QUIT) {
        Some(quit) => {
            if let Some(item) = item_of(app, &quit)? {
                menu.append(&item)?;
            }
        }
        None => menu.append(&PredefinedMenuItem::quit(app, Some("Quit Localix Code"))?)?,
    }
    Ok(menu)
}

/// Edit: the system's editing, then the Edit group's shortcuts.
fn edit_menu(app: &AppHandle, group: Option<&Group>) -> tauri::Result<Submenu<Wry>> {
    let menu = Submenu::new(app, EDIT, true)?;
    menu.append(&PredefinedMenuItem::undo(app, None)?)?;
    menu.append(&PredefinedMenuItem::redo(app, None)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&PredefinedMenuItem::cut(app, None)?)?;
    menu.append(&PredefinedMenuItem::copy(app, None)?)?;
    menu.append(&PredefinedMenuItem::paste(app, None)?)?;
    menu.append(&PredefinedMenuItem::select_all(app, None)?)?;
    if group.is_some_and(|group| !group.items.is_empty()) {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        fill(app, &menu, group)?;
    }
    Ok(menu)
}

/// Window: its group's shortcuts, then the system's own window items; the system lists the
/// windows under them.
fn window_menu(app: &AppHandle, group: Option<&Group>) -> tauri::Result<Submenu<Wry>> {
    let menu = Submenu::new(app, WINDOW, true)?;
    fill_but(app, &menu, group, &[presence::COLLAPSE])?;
    if group.is_some_and(|group| {
        group
            .items
            .iter()
            .any(|asked| asked.id != presence::COLLAPSE)
    }) {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    match own(group, presence::COLLAPSE) {
        Some(collapse) => {
            if let Some(item) = item_of(app, &collapse)? {
                menu.append(&item)?;
            }
        }
        None => menu.append(&PredefinedMenuItem::minimize(app, None)?)?,
    }
    menu.append(&PredefinedMenuItem::maximize(app, Some("Zoom"))?)?;
    menu.append(&PredefinedMenuItem::fullscreen(app, None)?)?;
    Ok(menu)
}

/// The groups that are menus of their own, in the table's order: all but the app's, Edit and
/// Window, which have their places.
pub(super) fn own_groups(groups: &[Group]) -> impl Iterator<Item = &Group> {
    let placed = [APP, EDIT, WINDOW];
    groups
        .iter()
        .filter(move |group| !placed.contains(&group.title.as_str()))
}

/// The whole bar for `groups`, set as the app's, its Window menu then the one the system lists the
/// windows in (only a menu already in the bar takes that).
fn set_bar(app: &AppHandle, groups: &[Group]) -> tauri::Result<()> {
    let (made, window) = bar(app, groups)?;
    app.set_menu(made)?;
    window.set_as_windows_menu_for_nsapp()?;
    // The page's own items of the app menu take the system's symbols (`menu_symbols.rs`).
    let titled = symbolled(groups.iter().find(|group| group.title == APP));
    app.run_on_main_thread(move || menu_symbols::apply(&titled))
}

/// The app group's items that take a system symbol, by the titles the menu shows them with.
pub(super) fn symbolled(group: Option<&Group>) -> Vec<(String, &'static str)> {
    group
        .map(|group| group.items.as_slice())
        .unwrap_or_default()
        .iter()
        .flat_map(entries)
        .filter_map(|entry| menu_symbols::symbol(&entry.id).map(|symbol| (entry.title, symbol)))
        .collect()
}

/// The whole bar for `groups`, and its Window menu.
fn bar(app: &AppHandle, groups: &[Group]) -> tauri::Result<(Menu<Wry>, Submenu<Wry>)> {
    let named = |title: &str| groups.iter().find(|group| group.title == title);
    let menu = Menu::new(app)?;
    menu.append(&app_menu(app, named(APP))?)?;
    menu.append(&edit_menu(app, named(EDIT))?)?;
    for group in own_groups(groups) {
        let held = Submenu::new(app, &group.title, true)?;
        fill(app, &held, Some(group))?;
        menu.append(&held)?;
    }
    let window = window_menu(app, named(WINDOW))?;
    menu.append(&window)?;
    Ok((menu, window))
}

/// The bar the app has before its page said its shortcuts: the app's menu, Edit and Window.
pub(super) fn install(app: &AppHandle) -> tauri::Result<()> {
    set_bar(app, &[])
}

/// The page's groups made the bar, again after the person changed a chord.
#[tauri::command]
pub(crate) fn menu(app: AppHandle, groups: Vec<Group>) -> Result<(), String> {
    set_bar(&app, &groups).map_err(|why| why.to_string())
}

/// An item picked: Buy Us a Coffee opens the tip page here; every other is told to the page of
/// the window in front.
pub(super) fn fired(app: &AppHandle, id: &str) {
    if presence::fired(app, id) {
        return;
    }
    if id == SUPPORT {
        if let Err(why) = tauri_plugin_opener::open_url(SUPPORT_URL, None::<&str>) {
            eprintln!("Localix Code: the tip page did not open: {why}");
        }
        return;
    }
    // The window in front does what its key does; the others never hear it.
    let told = match super::windows::in_front(app) {
        Some(front) => app.emit_to(front.label(), FIRED, id),
        None => app.emit_to("main", FIRED, id),
    };
    if let Err(why) = told {
        eprintln!("Localix Code: the menu's {id} was not told to the page: {why}");
    }
}

#[cfg(test)]
#[path = "menu_tests.rs"]
mod tests;
