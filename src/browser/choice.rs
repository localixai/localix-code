//! What a menu offers, for every platform: items (with a second line of detail where the system
//! shows one), headings of a group, lines between groups, and submenus. A page of
//! a panel sends its own (the board's card menu, the Store's), the strip's buttons theirs; the
//! system's menu shows them (menu.rs, menu_gtk.rs) and answers the place of the item picked.

use serde::Deserialize;

/// One line of a menu.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub(super) enum Entry {
    /// A submenu under `label`, checked (`marked`) when what is chosen in it is the one in use,
    /// as the agent of a chat's model.
    Sub {
        label: String,
        items: Vec<Entry>,
        #[serde(default)]
        marked: bool,
    },
    /// An item: picked, the menu answers its place among the items (lines and submenus' titles
    /// not counted, a submenu's items counted where they are).
    Item {
        label: String,
        /// Shown with a check mark.
        #[serde(default)]
        marked: bool,
        /// Shown, and not picked.
        #[serde(default)]
        off: bool,
        /// A picture beside it: an SVG in one colour, tinted as the item's text (macOS). Never
        /// from a page: the window's own menus alone set it.
        #[serde(skip)]
        icon: Option<&'static str>,
        /// Its keys, shown at its right as the system shows a shortcut (`cmd+t`); only a label:
        /// the keys themselves are the window's, whether or not the menu is open.
        #[serde(default)]
        key: Option<String>,
        /// A second, quieter line under its label (macOS 14 and later; elsewhere left out).
        #[serde(default)]
        detail: Option<String>,
        /// The menu opens with this item over the place it is shown at, as a pop-up button's
        /// does with its chosen item; only an item of the menu's own level, not a submenu's.
        #[serde(default)]
        here: bool,
    },
    /// The heading of the group under it: shown, never picked, and not counted as an item.
    Head { head: String },
    /// A line between groups.
    Line { line: bool },
}

/// `labels` as items, the one at `marked` checked.
pub(super) fn items(labels: &[&str], marked: Option<usize>) -> Vec<Entry> {
    (labels.iter().enumerate())
        .map(|(at, label)| Entry::Item {
            label: (*label).to_string(),
            marked: marked == Some(at),
            off: false,
            icon: None,
            key: None,
            detail: None,
            here: false,
        })
        .collect()
}

/// The items of `entries` in order, a submenu's in its place: what a pick's place counts (GTK's
/// menu counts its items so; AppKit's answers the item itself).
#[cfg(any(test, not(target_os = "macos")))]
pub(super) fn flat(entries: &[Entry]) -> Vec<&Entry> {
    let mut out = vec![];
    for entry in entries {
        match entry {
            Entry::Sub { items, .. } => out.extend(flat(items)),
            Entry::Item { .. } => out.push(entry),
            Entry::Head { .. } | Entry::Line { .. } => {}
        }
    }
    out
}

/// The place, among the items, of the first of the menu's own level marked `here`: the one the
/// menu opens over.
#[cfg_attr(
    not(any(target_os = "macos", test)),
    expect(dead_code, reason = "AppKit alone places a menu by an item")
)]
pub(super) fn here(entries: &[Entry]) -> Option<usize> {
    let mut at = 0;
    for entry in entries {
        match entry {
            Entry::Item { here: true, .. } => return Some(at),
            Entry::Item { .. } => at += 1,
            Entry::Sub { items, .. } => at += flat_len(items),
            Entry::Head { .. } | Entry::Line { .. } => {}
        }
    }
    None
}

/// How many items `entries` hold, a submenu's counted.
fn flat_len(entries: &[Entry]) -> usize {
    entries
        .iter()
        .map(|entry| match entry {
            Entry::Item { .. } => 1,
            Entry::Sub { items, .. } => flat_len(items),
            Entry::Head { .. } | Entry::Line { .. } => 0,
        })
        .sum()
}

#[cfg(test)]
#[path = "choice_tests.rs"]
mod tests;
