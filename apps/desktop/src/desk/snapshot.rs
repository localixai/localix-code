//! The window as a chat's agent reads it ahead of its tabs (`list`): the project it works in and
//! its folder, the work session its chat is in, the project's branch and how many files are
//! uncommitted, and what in the project waits for the person. Each is an entry of the listing
//! under a key of its own that is always there, so `since` says one again only when it changed.

use crate::projects;

use crate::desk::listed::Entry;
use crate::desk::{Call, Desk};

/// The most events waiting named on the line; the rest are counted.
const NAMED: usize = 3;

impl Desk {
    /// The window's entries for `call`, from the chat or terminal `from`.
    pub(in crate::desk) fn window_entries(&self, call: &Call, from: &str) -> Vec<Entry> {
        let group = projects::key(call.project.id);
        let name =
            (self.project_names().remove(&group)).unwrap_or_else(|| call.project.name.clone());
        let session = (self.board_session(from)).map_or_else(|| "none".into(), |(_, name)| name);
        let git = (self
            .chat_repo(from)
            .or_else(|| self.project_repo(call.project.id)))
        .and_then(|repo| repo.last())
        .map_or_else(|| "not read yet".into(), |snap| snap.state.line());
        let line = |key: &str, words: String| Entry {
            section: crate::desk::args::listing("window"),
            key: format!("window:{key}"),
            line: format!("{key}: {words}"),
        };
        vec![
            line(
                "project",
                format!("{name} ({})", call.project.path.display()),
            ),
            line("session", session),
            line("git", git),
            line("waiting", waiting_line(&self.waiting_in(&group))),
        ]
    }
}

/// What waits for the person, by title: the first few named, the rest counted.
pub(super) fn waiting_line(titles: &[String]) -> String {
    match titles {
        [] => "nothing for the person".into(),
        _ if titles.len() <= NAMED => titles.join("; "),
        _ => format!(
            "{}; and {} more",
            titles[..NAMED].join("; "),
            titles.len() - NAMED
        ),
    }
}

#[cfg(test)]
#[path = "snapshot_tests.rs"]
mod tests;
