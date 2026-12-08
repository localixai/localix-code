//! The window's two bars besides the strip, as the deck tells them: the view under the strip
//! (a terminal's find row, and the start of a new tab with the agents installed) and the status
//! bar (the project's Git as each read of it comes, and what runs for the app out of sight,
//! `status_items.rs`, on a refresh). What a refresh tells reaches a page only when it changed
//! (`Deck::say`).

use super::super::host::GitFor;
use super::super::status_items;
use super::super::{agents, strip};
use super::{Deck, Part};

impl Deck {
    /// The agents installed, their marks where no tab is left, said to the view under the strip.
    pub(super) fn tell_nav(&self, nav: &wry::WebView) {
        let starts = strip::starts(&agents::listed());
        self.say((Part::Nav, nav), "starts", &starts);
    }

    /// The status bar's own items, as their owners tell them now.
    pub(super) fn tell_status(&self) {
        if let Some(status) = &self.status {
            let script = status_items::script(&status_items::now());
            self.say((Part::Status, status), "items", &script);
        }
    }

    /// Project `project`'s Git, read for `to`: the side draws its Git view of the repository
    /// it shows, the status bar the project's own branch and changes.
    pub(in super::super) fn tell_git(&self, project: &str, to: GitFor, state: &serde_json::Value) {
        let script = format!(
            "Git({},{})",
            crate::page::json(&serde_json::json!(project)),
            crate::page::json(state)
        );
        match to {
            GitFor::Side => {
                if let Some(side) = &self.side {
                    let _ = side.evaluate_script(&script);
                }
            }
            GitFor::Status => {
                if let Some(status) = &self.status {
                    self.say((Part::Status, status), "git", &script);
                }
            }
        }
    }
}
