//! What a session's chat attaches of its session besides files (`crate::kind::Source`): which
//! sources there are, told to its page as they change (`Told::Sources`, from
//! `chat_context.rs`); what one holds, gathered as a message goes, off the window's thread (the
//! project's Git, the session's terminal: its last lines of history and screen); what a
//! source's chip leads to, brought in front (the side's Git view, the session's terminal).

use std::path::Path;

use serde_json::{Value, json};

use super::Desk;
use crate::git::Commit;
use crate::kind::{Gathered, Shown, Source};
use crate::ledger::{self, Kind, Row};

/// How many lines of a terminal's history and screen a message takes.
const TERMINAL_LINES: usize = 300;

impl Desk {
    /// The terminal of the session chat `key` is the companion of: the one its centre stack
    /// shows, else the first of its documents, else any of its panes; its row and its title
    /// (the title its program sets, else its command, else "shell").
    pub(super) fn session_terminal(&self, key: &str) -> Option<(Row, String)> {
        let (row, _) = crate::lock(&self.ledger).get(key).copied()?;
        let found = (self.feed.store()).read(|db| {
            let Some(id) = crate::layout::tab_of(db, row)? else {
                return Ok(None);
            };
            let Some(tab) = crate::layout::tab(db, id)? else {
                return Ok(None);
            };
            let tree = &tab.tree;
            for pane in (tree.doc().into_iter())
                .chain(tree.stacked())
                .chain(tree.panes())
            {
                if let Some(held) = ledger::get(db, pane)?
                    && held.kind == Kind::Terminal
                {
                    let title = [held.title, held.command.unwrap_or_default()]
                        .into_iter()
                        .find(|title| !title.trim().is_empty())
                        .unwrap_or_else(|| "shell".into());
                    return Ok(Some((pane, title)));
                }
            }
            Ok(None)
        });
        found.ok().flatten()
    }

    /// The key of the terminal of chat `key`'s session (`t3`), while it is open.
    fn session_terminal_key(&self, key: &str) -> Option<String> {
        let (pane, _) = self.session_terminal(key)?;
        let ledger = crate::lock(&self.ledger);
        let found = ledger
            .iter()
            .find(|(term, (kept, _))| *kept == pane && term.starts_with('t'));
        found.map(|(term, _)| term.clone())
    }

    /// What `source` of chat `key`'s session holds now, read in the project at `folder`: Git's
    /// changes or a commit, or the last lines of the session's terminal. It reads Git or a
    /// terminal, so it is never asked on the window's thread.
    pub(super) fn chat_gather(
        &self,
        key: &str,
        folder: &Path,
        source: &Source,
    ) -> Result<Gathered, String> {
        let (text, truncated) = match source {
            Source::Changes => crate::git::gather::changes(folder)?,
            Source::Commit(sha) => crate::git::gather::commit(folder, sha)?,
            Source::Terminal => {
                let term = (self.session_terminal_key(key))
                    .ok_or_else(|| "This session has no terminal.".to_string())?;
                let id = (term.strip_prefix('t').and_then(|id| id.parse().ok()))
                    .ok_or_else(|| format!("{term} is no terminal"))?;
                let text = self.session(id)?.last_lines(TERMINAL_LINES);
                crate::git::gather::cut(text, crate::git::gather::MOST)
            }
        };
        Ok(Gathered { text, truncated })
    }

    /// What a source's chip in chat `key` (of the project grouped as `group`) leads to,
    /// brought in front: the side's Git view of the project, or the session's terminal, which
    /// takes the keys as the person's click on it would give them.
    pub(super) fn chat_show(&self, key: &str, group: &str, what: Shown) {
        let Some(browser) = &self.browser else {
            return;
        };
        match what {
            Shown::Git => {
                browser.go(group);
                browser.click("side git");
            }
            Shown::Terminal => match self.session_terminal_key(key) {
                Some(term) => {
                    browser.go(group);
                    browser.click(&format!("show {term}"));
                }
                None => log::info!("chat {key}: its session has no terminal to show"),
            },
        }
    }

    /// Text a chat's person copied, on the system's pasteboard.
    pub(super) fn chat_copy(&self, text: &str) {
        if let Some(browser) = &self.browser {
            browser.copy(text);
        }
    }
}

/// The sources a chat can attach, as its page is told them: the project's uncommitted count
/// and newest commits (none before Git was read: `git`), the project folder's name, and the
/// session's terminal by its title.
pub(super) fn sources(
    git: Option<(usize, &[Commit])>,
    folder: &str,
    terminal: Option<&str>,
) -> Value {
    let (count, commits) = git.unwrap_or((0, &[]));
    json!({
        "changes": { "count": count, "folder": folder },
        "terminal": terminal.map(|title| json!({ "title": title })),
        "commits": commits,
    })
}

#[cfg(test)]
#[path = "chat_sources_tests.rs"]
mod tests;
