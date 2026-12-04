//! The status bar's Git: for each window, the project it shows, that project's own repository
//! read and watched (`crate::git::Repo`, the one its chats read too, so the chips over a chat's
//! field and the bar count the same), each snapshot told to the status bars that show the
//! project. It follows the project whether or not the side's Git view is in sight.

use crate::git::{Listening, Repo, Snapshot};
use crate::layout::WindowId;
use crate::projects::{self, ProjectId};

use super::Desk;

/// A window's status bar following its project's Git: what it follows, held while it does.
pub(super) struct Followed {
    project: ProjectId,
    repo: Repo,
    _listening: Listening,
}

impl Desk {
    /// Window `window` shows the project of key `group` now: its status bar follows that
    /// project's Git, told the last snapshot at once when one was read, and lets go of the
    /// project it followed before.
    pub(super) fn status_follows(&self, group: &str, window: Option<WindowId>) {
        let Some(project) = projects::of_key(group) else {
            return;
        };
        let mut followed = crate::lock(&self.gits.statuses);
        if followed
            .get(&window)
            .is_some_and(|held| held.project == project)
        {
            return;
        }
        let Some(known) = self.project_by_id(project) else {
            followed.remove(&window);
            return;
        };
        let repo = Repo::open(&known.path, crate::browser::file_picture);
        let (browser, key) = (self.browser.clone(), group.to_string());
        let tell = move |snap: &Snapshot| {
            if let Some(browser) = &browser {
                browser.git_status(&key, serde_json::to_value(&snap.state).unwrap_or_default());
            }
        };
        match repo.last() {
            Some(snap) => tell(&snap),
            None => repo.refresh(),
        }
        let listening = repo.listen(tell);
        let held = Followed {
            project,
            repo,
            _listening: listening,
        };
        let before = followed.insert(window, held);
        drop(followed);
        drop(before);
    }
}

impl Desk {
    /// The repository a status bar follows for `project`, read and watched; none when no
    /// window shows it.
    pub(super) fn project_repo(&self, project: ProjectId) -> Option<Repo> {
        (crate::lock(&self.gits.statuses).values())
            .find(|held| held.project == project)
            .map(|held| held.repo.clone())
    }
}

#[cfg(test)]
#[path = "git_status_tests.rs"]
mod tests;
