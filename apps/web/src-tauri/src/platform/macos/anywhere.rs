//! The shortcut that works in any app, New Session from Any App: the page tells its chord from the
//! one shortcut table as it starts and whenever the person changes it or takes it off, and the
//! system gives its press to the app alone. Pressed, the window comes in front on a new chat, as
//! New Session does in the Dock's menu (`dock.rs`). Needs no permission of the person's: the system
//! tells the app of this chord and of no other key.

use tauri::{AppHandle, Wry};
use tauri_plugin_global_shortcut::{Builder, GlobalShortcutExt as _, Shortcut, ShortcutState};

use super::{dock, menu};

/// The plugin that hears the chord.
pub(super) fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
    Builder::new()
        .with_handler(|app, _, event| {
            if event.state() == ShortcutState::Pressed {
                dock::picked(app, dock::NEW.0);
            }
        })
        .build()
}

/// The table's chord as the system takes it; none for one it cannot read.
fn shortcut(keys: &str) -> Option<Shortcut> {
    menu::accelerator(keys)?.parse().ok()
}

/// Takes `keys` from the system in place of the chord before it; none gives it back.
#[tauri::command]
pub(crate) fn anywhere(app: AppHandle, keys: Option<String>) -> Result<(), String> {
    let wanted = keys
        .map(|keys| shortcut(&keys).ok_or(format!("{keys} is no key the system takes")))
        .transpose()?;
    let system = app.global_shortcut();
    // Every window's page tells the same chord: the one already taken stays.
    if wanted.is_some_and(|wanted| system.is_registered(wanted)) {
        return Ok(());
    }
    system.unregister_all().map_err(|why| why.to_string())?;
    match wanted {
        Some(wanted) => system.register(wanted).map_err(|why| why.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use tauri_plugin_global_shortcut::{Code, Modifiers};

    use super::*;

    #[test]
    fn the_tables_chord_is_the_systems() {
        let held = Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER;
        assert_eq!(
            shortcut("ctrl+alt+cmd+n"),
            Some(Shortcut::new(Some(held), Code::KeyN))
        );
    }

    #[test]
    fn every_key_a_person_can_record_is_read() {
        for key in "abcdefghijklmnopqrstuvwxyz0123456789[],./;'-=`\\".chars() {
            assert!(shortcut(&format!("alt+cmd+{key}")).is_some(), "{key}");
        }
        for key in ["enter", "tab", "space", "backspace", "delete", "up", "left"] {
            assert!(shortcut(&format!("alt+cmd+{key}")).is_some(), "{key}");
        }
    }
}
