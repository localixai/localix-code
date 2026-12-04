//! A repository's state in one line, as an agent reads the window (`desk/snapshot.rs`): its
//! branch (or the commit it is detached at), how far it is from its upstream, what operation is
//! under way, and how many files are uncommitted.

use std::fmt::Write as _;

use super::state::{Operation, Repo, State};

impl State {
    /// This state in a line.
    pub(crate) fn line(&self) -> String {
        match self.repo {
            Repo::None => return "not a repository".into(),
            Repo::NoGit => return "Git is not installed".into(),
            Repo::Ok => {}
        }
        let head = &self.head;
        let mut words = match (&head.branch, &head.head) {
            (Some(branch), _) if !head.detached => format!("on {branch}"),
            (_, Some(commit)) => format!("detached at {}", commit.get(..7).unwrap_or(commit)),
            _ => "no commit yet".into(),
        };
        if head.ahead > 0 {
            let _ = write!(words, ", {} ahead", head.ahead);
        }
        if head.behind > 0 {
            let _ = write!(words, ", {} behind", head.behind);
        }
        if let Some(operation) = self.operation {
            let what = match operation {
                Operation::Merge => "a merge",
                Operation::Rebase => "a rebase",
                Operation::CherryPick => "a cherry-pick",
                Operation::Revert => "a revert",
            };
            let _ = write!(words, ", {what} under way");
        }
        let _ = match self.files {
            0 => write!(words, ", nothing uncommitted"),
            1 => write!(words, ", 1 file uncommitted"),
            n => write!(words, ", {n} files uncommitted"),
        };
        words
    }
}

#[cfg(test)]
#[path = "line_tests.rs"]
mod tests;
