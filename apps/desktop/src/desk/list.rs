//! What is open: an owner's tabs, a line each, with what the window says of each and where it
//! lies; for a chat's agent, the window as it stands (`snapshot.rs`), then the session its chat
//! is in and the tabs it opened, under a version (`list`), followed by the pages open in the
//! person's Chrome when it is reached (chrome.rs); and the window and every owner's tabs
//! (`app/status`).

use std::fmt::Write as _;

use super::actions::{Kind, parse};
use super::listed::Entry;
use super::{Call, Desk};

#[path = "snapshot.rs"]
mod snapshot;

impl Desk {
    /// What is open, as `call`'s caller reads it. The person's API reads the owner's tabs, a
    /// line each. A chat's agent reads the window's state, then the panes of its chat's session (the chat marked
    /// `this chat`, its own `yours`), then its tabs elsewhere, under a version: given that
    /// version back as `since`, it reads only what changed (`listed.rs`).
    pub(super) fn list(&self, call: &Call, since: Option<u64>) -> String {
        let listed = self.window_list(call, since);
        match self.chrome_list() {
            Some(chrome) => format!("{listed}\n\nIn Chrome:\n{chrome}"),
            None => listed,
        }
    }

    /// What is open in the window, as `call`'s caller reads it.
    fn window_list(&self, call: &Call, since: Option<u64>) -> String {
        let window = self.window_listing();
        let Some(from) = call.from else {
            let keys = crate::lock(&self.registry).tabs_of(call.owner);
            let lines: Vec<String> = (keys.iter())
                .filter_map(|key| self.line(key, &window))
                .collect();
            return match lines.is_empty() {
                true => "No tabs open.".into(),
                false => lines.join("\n"),
            };
        };
        let mut entries = self.window_entries(call, from);
        let tabs = self.entries(call.owner, from, &window);
        if tabs.is_empty() {
            entries.push(Entry {
                section: "",
                key: String::new(),
                line: super::args::listing("nothing_open").into(),
            });
        }
        entries.extend(tabs);
        crate::lock(&self.listings).answer(from, entries, since, "")
    }

    /// The panes of the session `from` is in, marked, then `owner`'s tabs elsewhere.
    fn entries(&self, owner: &str, from: &str, window: &[crate::WindowTab]) -> Vec<Entry> {
        let session = self.panes_beside(from);
        let registry = crate::lock(&self.registry);
        let mine = registry.tabs_of(owner);
        let mark = |key: &str| match () {
            () if key == from => " [this chat]",
            () if registry.owner_named(key).as_deref() == Some(owner) => " [yours]",
            () => "",
        };
        let entry = |section, key: &String, mark: &str| {
            let line = self.line(key, window)?;
            Some(Entry {
                section,
                key: key.clone(),
                line: line.replacen(':', &format!("{mark}:"), 1),
            })
        };
        let here = (session.iter()).filter_map(|key| entry("This session:", key, mark(key)));
        let elsewhere = (mine.iter())
            .filter(|key| !session.contains(key))
            .filter_map(|key| entry("Yours elsewhere:", key, ""));
        here.chain(elsewhere).collect()
    }

    /// The keys of the panes in the tab pane `key` is in, in the tab's order; only `key` when
    /// it is in none the layout knows.
    fn panes_beside(&self, key: &str) -> Vec<String> {
        let Some((row, _)) = crate::lock(&self.ledger).get(key).copied() else {
            return vec![key.to_string()];
        };
        let tree = (self.feed.store()).read(|db| {
            let Some(tab) = crate::layout::tab_of(db, row)? else {
                return Ok(None);
            };
            Ok(crate::layout::tab(db, tab)?.map(|tab| tab.tree))
        });
        let Ok(Some(tree)) = tree else {
            return vec![key.to_string()];
        };
        let ledger = crate::lock(&self.ledger);
        (tree.panes().into_iter())
            .filter_map(|pane| {
                (ledger.iter())
                    .find(|(_, (row, _))| *row == pane)
                    .map(|(key, _)| key.clone())
            })
            .collect()
    }

    fn window_listing(&self) -> Vec<crate::WindowTab> {
        (self.browser.as_ref())
            .and_then(crate::browser::Browser::listing)
            .unwrap_or_default()
    }

    /// Tab `key`'s line: its id and kind, whether it is in sight, where it lies, what it holds.
    fn line(&self, key: &str, window: &[crate::WindowTab]) -> Option<String> {
        let tab = parse(key, &self.made.kinds)?;
        let known = window.iter().find(|w| w.id == key);
        let detail = match (tab.kind, known) {
            (Kind::Board, _) => self.board_summary(&tab.key),
            (Kind::File, _) => self.file_summary(&tab.key),
            (Kind::Made(about), _) => self.made_summary(about),
            (_, Some(w)) => format!("{} {}", w.title, w.detail).trim().to_string(),
            (Kind::Term, None) => self
                .session(tab.id)
                .map(|s| s.command().to_string())
                .unwrap_or_default(),
            (Kind::Web, None) => "in Chrome".to_string(),
        };
        let shown = if known.is_some_and(|w| w.shown) {
            " [shown]"
        } else {
            ""
        };
        let placed = (self.placed_words(key)).map_or_else(String::new, |at| format!(" {at}"));
        Some(format!(
            "{key} ({}){shown}{placed}: {detail}",
            tab.kind.name()
        ))
    }

    /// The window and every owner's tabs, for `app/status`.
    pub fn status(&self) -> String {
        let window = match &self.browser {
            Some(_) if self.panels_open() => "open",
            // Shown with no tab in it: the window's start of a new tab.
            Some(browser) if browser.shown() => "open, no tab",
            Some(_) => "not open yet",
            None => "none (no display, or --no-window)",
        };
        let registry = crate::lock(&self.registry);
        let mut out = format!(
            "window: {window}\nterminals: {}",
            crate::lock(&self.sessions).len()
        );
        if let Some(why) = self.feed.store().kept_in_memory() {
            let _ = write!(
                out,
                "\nstorage: memory only, nothing is kept (database: {why})"
            );
        }
        for (owner, tabs) in registry.owners() {
            let _ = write!(out, "\n{owner}: {}", tabs.join(" "));
        }
        out
    }
}
