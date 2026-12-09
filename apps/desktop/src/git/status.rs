//! A folder's changed files, as localixd's status names them, put in the three groups the Git
//! view shows: conflicts, what is staged (the index against the head) and what changed (the
//! work tree against the index). A file staged in part is in both; what git ignores is in none.

use std::collections::BTreeMap;

use super::port::{File, Mark};
use super::state::{Counted, Counts};

/// One path in a group, as status names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Change {
    /// Under the project's folder, names joined by `/`.
    pub(crate) path: String,
    /// Where a rename or a copy came from.
    pub(crate) from: Option<String>,
    /// One of `M A D R C T U !`.
    pub(crate) status: char,
}

/// The groups, each by path.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Groups {
    pub(crate) conflicts: Vec<Change>,
    pub(crate) staged: Vec<Change>,
    pub(crate) changes: Vec<Change>,
}

/// `files` in their groups, each sorted by path, and the lines counted of each.
pub(super) fn grouped(files: &[File]) -> (Groups, Counted) {
    let mut groups = Groups::default();
    let mut counted = Counted::default();
    let count = |into: &mut BTreeMap<String, Counts>, path: &str, lines: Option<Counts>| {
        if let Some(lines) = lines {
            into.insert(path.to_owned(), lines);
        }
    };
    for file in files {
        let change = |status: char| Change {
            path: file.path.clone(),
            from: file.from.clone().filter(|_| matches!(status, 'R' | 'C')),
            status,
        };
        match (file.index, file.worktree) {
            (Mark::Ignored, _) | (_, Mark::Ignored) => {}
            (Mark::Conflicted, _) | (_, Mark::Conflicted) => groups.conflicts.push(change('!')),
            (Mark::Untracked, _) | (_, Mark::Untracked) => {
                groups.changes.push(change('U'));
                count(&mut counted.untracked, &file.path, file.changed);
            }
            (index, worktree) => {
                if let Some(letter) = letter(index) {
                    groups.staged.push(change(letter));
                    count(&mut counted.staged, &file.path, file.staged);
                }
                if let Some(letter) = letter(worktree) {
                    groups.changes.push(change(letter));
                    count(&mut counted.tree, &file.path, file.changed);
                }
            }
        }
    }
    for group in [
        &mut groups.conflicts,
        &mut groups.staged,
        &mut groups.changes,
    ] {
        group.sort_by(|a, b| a.path.cmp(&b.path));
    }
    (groups, counted)
}

/// A state's letter as the view shows it; none when nothing changed. One the window does not
/// know reads as modified.
fn letter(mark: Mark) -> Option<char> {
    match mark {
        Mark::Unmodified => None,
        Mark::Added => Some('A'),
        Mark::Deleted => Some('D'),
        Mark::Renamed => Some('R'),
        Mark::Copied => Some('C'),
        Mark::TypeChanged => Some('T'),
        Mark::Modified | Mark::Untracked | Mark::Ignored | Mark::Conflicted | Mark::Other => {
            Some('M')
        }
    }
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
