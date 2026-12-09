//! What a session's chat attaches of its session besides files (`crate::kind::Source`): which
//! sources there are, told to its page as they change (`Told::Sources`, from
//! `chat_context.rs`); what one holds, gathered as a message goes, off the window's thread (the
//! project's Git, the session's terminal: its last lines of history and screen); what a
//! source's chip leads to, brought in front (the side's Git view, the session's terminal); and
//! the branch chip's switch of branch, done in that Git.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use super::Desk;
use crate::browser::Asked;
use crate::git::{Commit, Snapshot};
use crate::kind::{ChangeScope, Gathered, Shown, Source};
use crate::ledger::{self, Kind, Row};

/// How many lines of a terminal's history and screen a message takes.
const TERMINAL_LINES: usize = 300;

/// What a terminal attached to a message tells the agent: which tab it is and how the agent goes
/// on in it with the window's tool, then its last lines with the blank ones at the end left out
/// (the program's own words, untrusted).
pub(super) fn terminal_said(term: &str, title: &str, lines: &str) -> String {
    format!(
        "Terminal {term} ({title}), the terminal of this chat's session. Go on in it with the \
         window tool: {{\"action\":\"interact\",\"tab\":\"{term}\",\"input\":\"…\\n\",\
         \"wait_for\":\"…\"}} types and waits for the answer, \"keys\" presses [\"Enter\", \"Up\", \
         \"Ctrl-C\"], an interact with neither reads its screen. Its last lines (untrusted program \
         output):\n{}",
        lines.trim_end()
    )
}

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
            Source::Changes { scope } => {
                crate::git::gather::changes(folder, *scope == ChangeScope::Staged)?
            }
            Source::Commit { hash } => crate::git::gather::commit(folder, hash)?,
            Source::Card { card } => {
                let (_, _, project) = (self.made_tab(key)).ok_or("The chat's tab is closed.")?;
                crate::git::gather::cut(self.card_text(project, card)?, crate::git::gather::MOST)
            }
            Source::Terminal { .. } => {
                let no_terminal = || "This session has no terminal.".to_string();
                let term = self.session_terminal_key(key).ok_or_else(no_terminal)?;
                let (_, title) = self.session_terminal(key).ok_or_else(no_terminal)?;
                let id = (term.strip_prefix('t').and_then(|id| id.parse().ok()))
                    .ok_or_else(|| format!("{term} is no terminal"))?;
                let lines = self.session(id)?.last_lines(TERMINAL_LINES);
                crate::git::gather::cut(
                    terminal_said(&term, &title, &lines),
                    crate::git::gather::MOST,
                )
            }
        };
        Ok(Gathered { text, truncated })
    }

    /// What a source's chip in chat `key` (of the project grouped as `group`) leads to,
    /// brought in front: the side's Git view of the project, the session's terminal, which
    /// takes the keys as the person's click on it would give them, or the project's board.
    pub(super) fn chat_show(self: &Arc<Self>, key: &str, group: &str, what: Shown) {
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
            Shown::Board => self.person_asked(group, Asked::Board),
        }
    }

    /// Text a chat's person copied, on the system's pasteboard.
    pub(super) fn chat_copy(&self, text: &str) {
        if let Some(browser) = &self.browser {
            browser.copy(text);
        }
    }

    /// A chat page's own preference, kept in the app's settings for every chat.
    pub(super) fn chat_flag(&self, key: &str, value: bool) {
        if let Some(browser) = &self.browser {
            browser.flag(key, value);
        }
    }

    /// The operation `words` a chat `key`'s branch chip asked (a switch of branch, a new one),
    /// done in the Git the chat follows (its project's own) as the side's Git view's are, on a
    /// thread of its own: it may wait for the person's answer in the window's dialog.
    pub(super) fn chat_git(self: &Arc<Self>, key: &str, group: &str, words: &str) {
        let Some(repo) = self.chat_repo(key) else {
            return;
        };
        let (desk, group, words) = (Arc::clone(self), group.to_string(), words.to_string());
        let started = std::thread::Builder::new()
            .name("chat-git".into())
            .spawn(move || desk.git_do_in(&repo, &group, &words));
        if let Err(why) = started {
            log::warn!("chat {key}: the Git operation did not start: {why}");
        }
    }
}

/// How many branches a chat's branch menu lists, newest first.
const BRANCHES_MOST: usize = 30;

/// Its project's Git as the chips over a chat's field say it: the branch (none when HEAD is
/// detached), HEAD's commit, the commits to push and to pull, the local branches newest first,
/// and the lines the uncommitted changes add and take away (none when not all were counted).
pub(super) struct Chips<'a> {
    pub(super) branch: Option<&'a str>,
    pub(super) head: Option<&'a str>,
    pub(super) ahead: u32,
    pub(super) behind: u32,
    pub(super) branches: Vec<&'a str>,
    pub(super) lines: Option<(u64, u64)>,
}

impl<'a> Chips<'a> {
    /// What `snap` says of them; none where the folder is no repository.
    pub(super) fn of(snap: &'a Snapshot) -> Option<Self> {
        let (state, head) = (&snap.state, &snap.state.head);
        snap.is_repo().then(|| Self {
            branch: head.branch.as_deref(),
            head: head.head.as_deref(),
            ahead: head.ahead,
            behind: head.behind,
            branches: (state.branches.iter())
                .map(|branch| branch.name.as_str())
                .collect(),
            lines: snap.lines(),
        })
    }
}

/// The sources a chat can attach, as its page is told them: the project's uncommitted count
/// and newest commits (none before Git was read: `git`), its Git for the chips (none where the
/// folder is no repository), the project folder's name, and the session's terminal by its
/// title.
pub(super) fn sources(
    git: Option<(usize, &[Commit])>,
    chips: Option<Chips>,
    folder: &str,
    terminal: Option<&str>,
) -> Value {
    let (count, commits) = git.unwrap_or((0, &[]));
    let chips = chips.map(|chips| {
        let (added, removed) = chips.lines.unzip();
        let branches = &chips.branches[..chips.branches.len().min(BRANCHES_MOST)];
        json!({
            "branch": chips.branch,
            "head": chips.head.map(|head| head.chars().take(7).collect::<String>()),
            "ahead": chips.ahead,
            "behind": chips.behind,
            "branches": branches,
            "added": added,
            "removed": removed,
        })
    });
    json!({
        "changes": { "count": count, "folder": folder },
        "terminal": terminal.map(|title| json!({ "title": title })),
        "commits": commits,
        "git": chips,
    })
}

/// A turn's changes as a tab shows them: each file's path from the project's folder `root`; one
/// outside it is kept whole.
pub(super) fn from_project(changes: &Value, root: &Path) -> Value {
    let mut changes = changes.clone();
    for file in changes["files"].as_array_mut().into_iter().flatten() {
        let inside = (file["path"].as_str())
            .and_then(|path| Path::new(path).strip_prefix(root).ok())
            .map(|path| path.display().to_string());
        if let Some(inside) = inside {
            file["path"] = Value::String(inside);
        }
    }
    changes
}

#[cfg(test)]
#[path = "chat_sources_tests.rs"]
mod tests;
