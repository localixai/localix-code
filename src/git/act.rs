//! An operation done: its plan's untracked files moved to the Trash, then its Git commands in
//! order, the first that fails ending it with what it said. A change block is applied only
//! after its comparison was read again and the block found where the page saw it.

use std::path::Path;
use std::sync::Arc;

use serde::Deserialize;

use super::diff::{Section, section_patch};
use super::failure::failure;
use super::hunk::{Block, patch_for};
use super::op::{Checked, Limit, plan};
use super::run::Git;
use super::state::{Failure, Snapshot};

/// How a file is moved to the system's Trash, which only the window's side knows: never
/// deleted.
pub(crate) type Trash = Arc<dyn Fn(&Path) -> Result<(), String> + Send + Sync>;

/// What to do to one change block.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum HunkAction {
    /// From the work tree into the index.
    Stage,
    /// Out of the index.
    Unstage,
    /// Out of the work tree.
    Revert,
}

/// A change block of one file to stage, unstage or revert.
pub(crate) struct Hunk {
    pub(crate) action: HunkAction,
    pub(crate) section: Section,
    pub(crate) path: String,
    /// Where a staged rename came from.
    pub(crate) from: Option<String>,
    pub(crate) block: Block,
    /// Told when the block is not where the page saw it: nothing was done, and the page is to
    /// be told the comparison again.
    pub(crate) stale: Box<dyn FnOnce() + Send>,
}

/// What a project's worker is asked to do.
pub(crate) enum Act {
    Op { checked: Checked, trash: Trash },
    Hunk(Hunk),
}

impl Act {
    /// What the side shows as busy meanwhile.
    pub(super) fn busy(&self) -> &'static str {
        match self {
            Self::Op { checked, .. } => checked.busy(),
            Self::Hunk(hunk) => match hunk.action {
                HunkAction::Stage => "stage",
                HunkAction::Unstage => "unstage",
                HunkAction::Revert => "discard",
            },
        }
    }
}

fn plain(title: &str, line: &str, hint: Option<&str>) -> Failure {
    Failure {
        title: title.into(),
        line: line.into(),
        output: String::new(),
        hint: hint.map(Into::into),
    }
}

/// `act` done in the project at `root`, `snap` its last snapshot.
pub(super) fn act(root: &Path, snap: &Snapshot, act: Act) -> Result<(), Failure> {
    let git = Git::find(root).ok_or_else(|| plain("Git is not installed.", "", None))?;
    match act {
        Act::Op { checked, trash } => op(&git, root, snap, &checked, &trash),
        Act::Hunk(hunk) => block(&git, hunk),
    }
}

/// `git <args>` run as a change; what it said when it failed, as `what` failing.
fn step(git: &Git, what: &str, args: &[&str], limit: Limit, fed: &[u8]) -> Result<(), Failure> {
    match git.write(args, limit, fed) {
        Ok(ran) if ran.ok => Ok(()),
        Ok(ran) => Err(failure(what, &format!("{}{}", ran.err, ran.out))),
        Err(why) => Err(failure(what, &why)),
    }
}

fn op(
    git: &Git,
    root: &Path,
    snap: &Snapshot,
    checked: &Checked,
    trash: &Trash,
) -> Result<(), Failure> {
    let what = checked.title();
    if let Checked::Commit {
        message,
        amend: false,
        ..
    } = checked
        && message.trim().is_empty()
    {
        return Err(plain(
            "Commit failed",
            "The commit message is empty.",
            Some("Write a message, then commit."),
        ));
    }
    if let Checked::UndoCommit = checked {
        let parent = git.read(&["rev-parse", "--verify", "--quiet", "HEAD~1"]);
        return match parent.is_ok_and(|ran| ran.ok) {
            true => step(git, what, &["reset", "--soft", "HEAD~1"], Limit::Local, &[]),
            // The first commit: the branch goes back to having none, its files staged.
            false => step(git, what, &["update-ref", "-d", "HEAD"], Limit::Local, &[]),
        };
    }
    let mut planned = plan(checked, snap);
    if let Checked::DiscardAll = checked {
        planned.trash = untracked_tops(git);
    }
    for path in &planned.trash {
        let path = path.trim_end_matches('/');
        trash(&root.join(path)).map_err(|why| plain(&format!("{what} failed"), &why, None))?;
    }
    for planned in &planned.steps {
        let args: Vec<&str> = planned.args.iter().map(String::as_str).collect();
        step(git, what, &args, planned.limit, &[])?;
    }
    Ok(())
}

/// The untracked files and folders of the project, a folder whole once rather than each file.
fn untracked_tops(git: &Git) -> Vec<String> {
    let args = [
        "ls-files",
        "--others",
        "--exclude-standard",
        "--directory",
        "-z",
        "--",
        ".",
    ];
    let said = git.read(&args).ok().filter(|ran| ran.ok);
    (said.map(|ran| ran.out).unwrap_or_default().split('\0'))
        .filter(|path| !path.is_empty())
        .map(String::from)
        .collect()
}

/// One change block applied, when it is still where the page saw it.
fn block(git: &Git, hunk: Hunk) -> Result<(), Failure> {
    let (args, what): (&[&str], &str) = match (hunk.action, hunk.section) {
        (HunkAction::Stage, Section::Changes) => {
            (&["apply", "--cached", "--unidiff-zero", "-"], "Stage")
        }
        (HunkAction::Unstage, Section::Staged) => (
            &["apply", "--cached", "-R", "--unidiff-zero", "-"],
            "Unstage",
        ),
        (HunkAction::Revert, Section::Changes) => {
            (&["apply", "-R", "--unidiff-zero", "-"], "Revert")
        }
        _ => {
            (hunk.stale)();
            return Ok(());
        }
    };
    let read = section_patch(git, &hunk.path, hunk.from.as_deref(), hunk.section)
        .map_err(|why| plain(&format!("{what} failed"), &why, None))?;
    let Some(patch) = patch_for(&read, &hunk.block) else {
        (hunk.stale)();
        return Ok(());
    };
    step(git, what, args, Limit::Local, patch.as_bytes())
}
