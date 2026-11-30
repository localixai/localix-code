//! What is asked of the person before an operation runs, in the words the window's dialog shows:
//! a discard or a revert (which cannot be undone), an undo of the last commit, a push straight
//! to the remote's default branch, an amend of a commit the upstream has, and a new branch's
//! name. Whoever holds the window asks; this only says what.

use super::op::Checked;
use super::state::Snapshot;
use super::status::Change;

/// One question for the window's dialog.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Confirm {
    pub(crate) title: String,
    pub(crate) detail: String,
    /// The button that does it.
    pub(crate) yes: String,
    /// It cannot be undone: the dialog's danger tone.
    pub(crate) danger: bool,
    /// A name to type, with what stands in the empty field: `feature/name`.
    pub(crate) name: Option<&'static str>,
}

/// What a discard of `changes` asks.
pub(crate) fn discard(changes: &[Change]) -> Confirm {
    let title = match changes {
        [one] => {
            let name = one.path.rsplit('/').next().unwrap_or(&one.path);
            format!("Discard changes in \u{201c}{name}\u{201d}?")
        }
        many => format!("Discard changes in {} files?", many.len()),
    };
    let untracked = changes.iter().filter(|change| change.status == 'U').count();
    let detail = match (untracked, changes.len() - untracked) {
        (0, _) => "This can\u{2019}t be undone.",
        (_, 0) => "The untracked files go to the Trash.",
        _ => "This can\u{2019}t be undone. The untracked files go to the Trash.",
    };
    Confirm {
        title,
        detail: detail.into(),
        yes: "Discard Changes".into(),
        danger: true,
        name: None,
    }
}

/// What a revert of one change block asks.
pub(crate) fn revert() -> Confirm {
    Confirm {
        title: "Revert this change?".into(),
        detail: "This can\u{2019}t be undone.".into(),
        yes: "Revert".into(),
        danger: true,
        name: None,
    }
}

/// What `checked` asks before it runs against `snap`, if anything.
pub(crate) fn before(checked: &Checked, snap: &Snapshot) -> Option<Confirm> {
    let state = &snap.state;
    let quiet = |title: String, detail: String, yes: &str| Confirm {
        title,
        detail,
        yes: yes.into(),
        danger: false,
        name: None,
    };
    match checked {
        Checked::Discard(changes) => Some(discard(changes)),
        Checked::DiscardAll => Some(discard(&snap.groups.changes)),
        Checked::UndoCommit => {
            let summary = (state.last_commit.as_ref()).map_or("", |last| last.summary.as_str());
            Some(quiet(
                "Undo the last commit?".into(),
                format!("\u{201c}{summary}\u{201d} is taken back; its changes stay staged."),
                "Undo Commit",
            ))
        }
        Checked::Push => {
            let branch = state.head.branch.as_deref()?;
            (snap.default_branch.as_deref() == Some(branch)).then(|| {
                quiet(
                    format!("Push to \u{201c}{branch}\u{201d}?"),
                    "This pushes straight to the remote\u{2019}s default branch.".into(),
                    "Push",
                )
            })
        }
        Checked::Commit { amend: true, .. } => {
            let pushed = (state.last_commit.as_ref()).is_some_and(|last| last.pushed);
            let upstream = state.head.upstream.as_deref().unwrap_or("the upstream");
            pushed.then(|| {
                quiet(
                    "Amend a pushed commit?".into(),
                    format!(
                        "The last commit is on \u{201c}{upstream}\u{201d} already. Amending it rewrites it, and the next push has to be forced."
                    ),
                    "Amend Commit",
                )
            })
        }
        Checked::NameBranch => Some(Confirm {
            title: "New Branch".into(),
            detail: "A branch from the current commit, switched to at once.".into(),
            yes: "Create Branch".into(),
            danger: false,
            name: Some("feature/name"),
        }),
        Checked::Stage(_)
        | Checked::Unstage(_)
        | Checked::StageAll
        | Checked::UnstageAll
        | Checked::Commit { .. }
        | Checked::Checkout(_)
        | Checked::NewBranch(_)
        | Checked::Fetch
        | Checked::Pull
        | Checked::Init
        | Checked::Open(_) => None,
    }
}

#[cfg(test)]
#[path = "asks_tests.rs"]
mod tests;
