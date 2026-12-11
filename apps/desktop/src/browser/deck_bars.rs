//! The status bar besides the strip, as the deck tells it (the project's Git as each read of it
//! comes, and what runs for the app out of sight, `status_items.rs`, on a refresh). What a refresh
//! tells reaches a page only when it changed (`Deck::say`).

use super::super::host::GitFor;
use super::super::{account_row, status_items};
use super::{Deck, Part};

impl Deck {
    /// The status bar's own items, as their owners tell them now.
    pub(super) fn tell_status(&self) {
        if let Some(status) = &self.status {
            let script = status_items::script(&status_items::now());
            self.say((Part::Status, status), "items", &script);
        }
    }

    /// The Localix Account's row at the foot of the side, as held (`account_row.rs`).
    pub(super) fn tell_account(&self) {
        if let Some(side) = &self.side {
            self.say((Part::Side, side), "account", &account_row::script());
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
