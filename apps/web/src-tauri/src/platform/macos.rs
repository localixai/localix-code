//! macOS: the window clear over the system's material with the system's own buttons over its bar
//! (`tauri.macos.conf.json`: the overlay title bar, the buttons placed in the page's 38 pt bar,
//! `hudWindow` in dark and `sidebar` in light, always active), and the page told the window's
//! state as docs/ui.md says (`told.rs`); this Mac's localixd reached as the `local` device
//! (`machine.rs`), installed and started as the app opens, before anyone signs in; the copy of
//! localixd it starts found, installed and kept up to date by the
//! one keeper the app holds (`keeper.rs`); the app's menu bar made from the page's shortcut table
//! (`menu.rs`); files dropped from the Finder given to the page with their real places
//! (`drop.rs`); what waits for the person told as the system's notices and the Dock's count
//! (`notices.rs`); the last chats in the menu of the app's icon in the Dock (`dock.rs`); the one
//! shortcut that works in any app (`anywhere.rs`); the app's own updates from the product's one channel, made ready as the
//! person works and finished by a restart (`update.rs`); several windows, a tab torn out into its
//! own (`windows.rs`), each kept where it was left between launches (`placement.rs`); Minimize
//! putting a window out of sight still drawing, the app's icon bringing it back, and Quit
//! (`presence.rs`); what the person types kept as typed, no quote made curly (`typing.rs`); web
//! pages shown inside the window, each a WebKit view of its own over the
//! page, apart from the app (`pages/`); links go to the person's own browser, and the page's own
//! sign-in to the
//! Localix Account comes back from it by the app's scheme (`ai.localix.code:`, RFC 8252's
//! private-use scheme, `tauri.macos.conf.json`), as on the phone.

mod anywhere;
mod dock;
mod downloads;
mod drop;
mod keeper;
mod look;
mod machine;
mod menu;
mod menu_off;
mod menu_symbols;
mod notice_answers;
mod notices;
mod open;
mod pages;
mod pick;
mod placement;
mod presence;
mod quarantine;
mod told;
mod typing;
mod update;
mod windows;

use std::sync::Arc;

use tauri::{AppHandle, Builder, Emitter as _, Manager, RunEvent, Wry};

use super::Platform;
use crate::loopback;

/// The app on macOS.
pub(crate) struct Macos;

impl Platform for Macos {
    fn attach(builder: Builder<Wry>) -> Builder<Wry> {
        // Before the first web view: what the person types reaches the page as typed.
        typing::turn_off();
        builder
            .plugin(told::plugin())
            .plugin(tauri_plugin_deep_link::init())
            .plugin(anywhere::plugin())
            .manage(machine::Lines::default())
            .manage(drop::Dropped::default())
            .manage(downloads::MacDownloads::default())
            .manage(notices::Told::default())
            .manage(dock::Told::default())
            .manage(presence::Leaving::default())
            .manage(Arc::new(keeper::Keeper::of_this_app()))
            .setup(|app| {
                // The keeper's first look, on a thread of its own: it installs and starts nothing.
                let kept = app.state::<Arc<keeper::Keeper>>();
                keeper::commands::begin(app.handle(), &kept);
                // This Mac's localixd installed and running from the start, whoever is signed in.
                machine::begin(&kept);
                // The app's own updater and its first look, on a thread of its own.
                let updater = Arc::new(update::commands::of_this_app(app.handle()));
                update::commands::begin(app.handle(), &updater);
                app.manage(updater);
                // The first window where the person left it, before it is first drawn, with its
                // vibrancy aligned to the window's theme so Light mode never flashes dark.
                if let Some(main) = app.get_webview_window("main") {
                    look::apply_initial(&main);
                    placement::restore(&main);
                }
                // The bar before the page says its shortcuts: the app's menu, Edit and Window.
                menu::install(app.handle())?;
                // The menu of the app's icon: New Session until a page names its last chats.
                dock::install(app.handle());
                // A press on a notice heard from the start, even the one that opened the app.
                notices::follow(app.handle());
                // System sleep/display wake wakes every WebView so daemon streams verify liveness.
                let wake_app = app.handle().clone();
                localix_macos::follow_wake(Box::new(move || {
                    let _ = wake_app.emit("shell://wake", ());
                }));
                let left = app.handle().clone();
                localix_macos::follow_full_screen_left(Box::new(move || {
                    presence::left_full_screen(&left);
                }));
                let seen = app.handle().clone();
                localix_macos::follow_display(Box::new(move || told::tell_all(&seen)));
                let pushed = app.handle().clone();
                localix_macos::follow_fingers(Box::new(move |window, down| {
                    told::tell_fingers(&pushed, window, down);
                }));
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                look::look,
                machine::machine_open,
                machine::machine_send,
                machine::machine_close,
                machine::machine_home,
                keeper::commands::keeper_told,
                keeper::commands::keeper_update,
                keeper::commands::keeper_install,
                keeper::commands::keeper_reveal,
                menu::menu,
                dock::recents,
                anywhere::anywhere,
                menu_off::menu_off,
                notices::notices,
                drop::dropped,
                drop::dropped_read,
                drop::dropped_walk,
                update::commands::update_state,
                update::commands::update_check,
                update::commands::update_app,
                loopback::port_listen,
                loopback::port_stop,
                loopback::port_write,
                loopback::port_end,
                loopback::port_drop,
                loopback::port_took,
                windows::window_new,
                pick::pick_folder,
                open::open_safe_path,
                downloads::download_begin,
                downloads::download_write,
                downloads::download_finish,
                downloads::download_abort,
                downloads::download_open,
                downloads::download_reveal,
                pages::page_open,
                pages::page_close,
                pages::page_place,
                pages::page_go,
                pages::page_find,
                pages::page_size,
                pages::page_pick,
                pages::page_marks,
                pages::page_unpick,
                pages::hands_commands::page_hands_install,
                pages::hands_commands::page_hands,
                pages::hands_commands::page_shot
            ])
            .on_menu_event(|app, event| menu::fired(app, event.id().as_ref()))
            .on_window_event(|window, event| {
                // A window closed: its notices, pages, daemon sockets, ports and downloads go with it.
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    notices::forget(window.app_handle(), window.label());
                    pages::forget(window.app_handle(), window.label());
                    machine::forget(window.app_handle(), window.label());
                    loopback::forget(window.label());
                    downloads::forget(window.app_handle(), window.label());
                }
                // Behind another or closed: where it is kept for the next launch.
                if matches!(
                    event,
                    tauri::WindowEvent::Focused(false) | tauri::WindowEvent::CloseRequested { .. }
                ) && let Some(window) = window.app_handle().get_webview_window(window.label())
                {
                    placement::keep(&window.app_handle().clone(), &[window]);
                }
                // The last window is put away, not closed: only Quit ends the app.
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    presence::closing(window.app_handle(), window.label(), api);
                }
                if told::changes(event) {
                    told::tell(window);
                }
                // Back in front: the updater looks when a look is due.
                if matches!(event, tauri::WindowEvent::Focused(true)) {
                    update::commands::focused(window.app_handle());
                }
            })
    }

    fn ran(app: &AppHandle, event: &RunEvent) {
        match event {
            // The app's icon pressed: the windows put away come back, others in sight or not.
            RunEvent::Reopen { .. } => presence::reopened(app),
            // The app's own link pressed (a browser's Open Localix Code): its window in front.
            RunEvent::Opened { urls } => presence::opened(app, urls),
            RunEvent::ExitRequested { .. } => {
                placement::keep_all(app);
                downloads::forget_all(app);
            }
            _ => {}
        }
    }

    const CAPABILITIES: &'static [&'static str] = &[
        "links",
        "window-look",
        "this-machine",
        "keeper",
        "menu-bar",
        "computer-files",
        "notices",
        "recents",
        "anywhere-key",
        "on-disk",
        "updates",
        "windows",
        "returns",
        "pages",
        "page-hands",
        "page-cut",
        "downloads",
        "loopback",
    ];
}
