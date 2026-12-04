//! The side's Git view as the window hears it: its words go to the desk for the project the
//! window shows (the window reads no checkout), and a menu it asks for is the system's, its pick
//! handed back to the page as every page's is (`window.chosen`).

use super::super::super::panel::{Said, said as page_said};
use super::super::super::platform;
use super::super::{Asked, GitFor, Heard};
use super::On;

impl On<'_> {
    /// What the side's Git view said: `git refresh` and `git hidden` (in sight, out of it),
    /// `git do <json>` (an operation), `git diff <json path>` (the comparison of a path); told
    /// to the desk for the project shown. Whether it was the Git view's.
    pub(super) fn git_said(&self, said: &str) -> bool {
        let Some(rest) = said.strip_prefix("git ") else {
            return false;
        };
        let Some(open) = self.deck.as_ref() else {
            return true;
        };
        let project = open.shown_project(self.shared);
        match rest.strip_prefix("diff ") {
            Some(path) => {
                if let Ok(path) = serde_json::from_str::<String>(path) {
                    (self.shared).heard(&project, Heard::Asked(Asked::GitDiff(path)));
                }
            }
            None => self.shared.heard(&project, Heard::Git(rest)),
        }
        true
    }

    /// Project `project`'s Git state, drawn in this window's side or its status bar (`to`) when
    /// it shows that project: another project's state would be a change of project.
    pub(super) fn git_told(&self, project: &str, to: GitFor, state: &serde_json::Value) {
        if let Some(open) = self.deck.as_ref()
            && open.shown_project(self.shared) == project
        {
            open.tell_git(project, to, state);
        }
    }

    /// A menu the side's page asked for (`m x y [items]`, `a x y [items]`): shown over the side,
    /// and the place of the item picked handed to the page. Whether it was one.
    pub(super) fn side_menu(&self, said: &str) -> bool {
        if !(said.starts_with("m ") || said.starts_with("a ")) {
            return false;
        }
        let Some(Said::Menu(x, y, items, above)) = page_said(said) else {
            return false;
        };
        let Some(side) = self.deck.as_ref().and_then(|open| open.side_view()) else {
            return true;
        };
        let at = (f64::from(x), f64::from(y));
        if let Some(place) = platform::show(side, at, &items, above) {
            let _ = side.evaluate_script(&format!("window.chosen && window.chosen({place})"));
        }
        true
    }
}
