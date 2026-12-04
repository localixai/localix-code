//! What is open: an owner's tabs, a line each, with what the window says of each and where it
//! lies (`list`); the session a chat's agent works in and the tabs it opened (`state`, the
//! agent's first look); and the window and every owner's tabs (`app/status`).

use std::fmt::Write as _;

use super::Desk;
use super::actions::{Kind, parse};

impl Desk {
    /// The owner's tabs, one per line.
    pub(super) fn list(&self, owner: &str) -> String {
        self.prune_pages();
        let keys = crate::lock(&self.registry).tabs_of(owner);
        if keys.is_empty() {
            return "No tabs open.".into();
        }
        let window = self.window_listing();
        let lines: Vec<String> = (keys.iter())
            .filter_map(|key| self.line(key, &window))
            .collect();
        lines.join("\n")
    }

    /// What an agent working from pane `from` (a chat) sees of the window, a line a pane: the
    /// panes of the session `from` is in, it marked `this chat`, each one of `owner`'s marked
    /// `yours`; then `owner`'s tabs elsewhere. Short text, read by a model on every turn.
    pub fn state(&self, owner: &str, from: &str) -> String {
        self.prune_pages();
        let window = self.window_listing();
        let session = self.panes_beside(from);
        let registry = crate::lock(&self.registry);
        let mine = registry.tabs_of(owner);
        let marked = |key: &str| {
            let mark = match () {
                () if key == from => " [this chat]",
                () if registry.owner_named(key).as_deref() == Some(owner) => " [yours]",
                () => "",
            };
            self.line(key, &window)
                .map(|line| line.replacen(':', &format!("{mark}:"), 1))
        };
        let here: Vec<String> = session.iter().filter_map(|key| marked(key)).collect();
        let elsewhere: Vec<String> = (mine.iter())
            .filter(|key| !session.contains(key))
            .filter_map(|key| self.line(key, &window))
            .collect();
        drop(registry);
        let sections = [("This session:", here), ("Yours elsewhere:", elsewhere)];
        let said: Vec<String> = (sections.into_iter())
            .filter(|(_, lines)| !lines.is_empty())
            .map(|(title, lines)| format!("{title}\n{}", lines.join("\n")))
            .collect();
        match said.is_empty() {
            true => "Nothing is open for you yet: `window` opens a page, a terminal or a file \
                     beside this chat."
                .into(),
            false => said.join("\n"),
        }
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
            (Kind::Web, None) => String::new(),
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
        let window = match (&self.page, &self.browser) {
            (Some(page), _) if page.is_open() || self.panels_open() => "open",
            // Shown with no tab in it: the window's start of a new tab.
            (Some(_), Some(browser)) if browser.shown() => "open, no tab",
            (Some(_), _) => "not open yet",
            (None, _) => "none (no display, or --no-window)",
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
