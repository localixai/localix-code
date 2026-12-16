//! The app menu's own items in the system's look. Since macOS 26 a menu's items carry symbols, and
//! the system gives them to the items it knows by their action (About, Hide, Hide Others, Show
//! All, its own Quit). Settings… and Quit are the page's items (their chords are the person's,
//! `menu.rs`), which the system does not know, so it would leave them bare at the menu's edge
//! beside the indented items with symbols. They take the symbols the system's own Settings… and
//! Quit have (as TextEdit's), set on the items once the bar is in place.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSString;

/// The symbol each of the app menu's own items takes, by the page's id (`key-table.ts`).
const SYMBOLS: [(&str, &str); 2] = [("settings", "gearshape"), ("quit", "xmark.rectangle")];

/// The system symbol the app menu's item `id` takes; none for an item the system knows itself.
pub(super) fn symbol(id: &str) -> Option<&'static str> {
    SYMBOLS
        .iter()
        .find(|(own, _)| *own == id)
        .map(|(_, symbol)| *symbol)
}

/// Gives the items of the app menu titled as `titled` their symbols. On the main thread only: a
/// menu is the main thread's.
pub(super) fn apply(titled: &[(String, &'static str)]) {
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(main);
    let Some(menu) = app
        .mainMenu()
        .and_then(|bar| bar.itemAtIndex(0))
        .and_then(|first| first.submenu())
    else {
        return;
    };
    for (title, name) in titled {
        let Some(item) = menu.itemWithTitle(&NSString::from_str(title)) else {
            continue;
        };
        let image = NSImage::imageWithSystemSymbolName_accessibilityDescription(
            &NSString::from_str(name),
            None,
        );
        item.setImage(image.as_deref());
    }
}

#[cfg(test)]
mod tests {
    use super::symbol;

    #[test]
    fn settings_and_quit_take_the_system_s_symbols_and_nothing_else_does() {
        assert_eq!(symbol("settings"), Some("gearshape"));
        assert_eq!(symbol("quit"), Some("xmark.rectangle"));
        assert_eq!(symbol("check-updates"), None);
        assert_eq!(symbol("collapse"), None);
    }
}
