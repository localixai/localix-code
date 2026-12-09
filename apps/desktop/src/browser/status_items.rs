//! The status bar's own items: what runs for the whole app out of sight, each one quiet line
//! at the bar's right (localixd now; indexing and the other processes as they come). The
//! project's parts of the bar (its branch, its changes, its sessions at work, Terminal) are the
//! page's, from what the side is told. One list, so a new process adds its item here and never
//! draws one of its own. Pure: each item is worded from what its owner tells, and the bar is
//! told the list as `ST(items)` whenever one of them changes.

use serde::Serialize;

use crate::update::DaemonTold;

/// How an item reads: at rest, at work (the working ring the side draws), or waiting on the
/// person (the orange dot).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Tone {
    Quiet,
    Busy,
    Warn,
}

/// One item of the bar: its glyph (the strip's `GLYPHS`), its words, its tooltip and name for
/// assistive tools, and what a click says, as a click of the strip is said.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct Item {
    pub(super) id: &'static str,
    pub(super) glyph: &'static str,
    pub(super) words: String,
    pub(super) said: String,
    pub(super) tone: Tone,
    pub(super) does: &'static str,
}

/// Every item the bar holds now, in its order.
pub(super) fn now() -> Vec<Item> {
    localixd(&crate::update::localixd().told())
        .into_iter()
        .collect()
}

/// localixd, the daemon every chat speaks to: the version the chats use, an install while it
/// runs, a failed update until the next goes through. None until the app has looked for it (at
/// its start, off the window's thread) and found one. Clicked, it opens where localixd is
/// managed, the chat's localixd panel; while the window installs or updates it, which only
/// Settings shows, Settings.
pub(super) fn localixd(told: &DaemonTold) -> Option<Item> {
    let item = |words: String, said: String, tone, does| Item {
        id: "localixd",
        glyph: "daemon",
        words,
        said,
        tone,
        does,
    };
    let settings = "key settings localixd";
    if let Some(version) = told.installing {
        let said = format!("localixd {version} is being installed: open Settings");
        return Some(item(
            format!("Installing localixd {version}\u{2026}"),
            said,
            Tone::Busy,
            settings,
        ));
    }
    let used = told.used.as_ref()?;
    let words = match used.version {
        Some(version) => format!("localixd {version}"),
        None => "localixd".to_string(),
    };
    Some(match &told.failed {
        Some(why) => item(words, format!("{why}: open Settings"), Tone::Warn, settings),
        None => {
            let said = format!("{words}, {}: Manage localixd", used.from.words());
            item(words, said, Tone::Quiet, "key localixd")
        }
    })
}

/// The bar's call that draws `items`.
pub(super) fn script(items: &[Item]) -> String {
    format!(
        "ST({})",
        serde_json::to_string(items).unwrap_or_else(|_| "[]".into())
    )
}

#[cfg(test)]
#[path = "status_items_tests.rs"]
mod tests;
