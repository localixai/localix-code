//! A folder's status, asked of git in parts that wait on none of the others: the files, their
//! counts, what git ignores, the operation under way and the remote a push goes to. The shell
//! runs the parts side by side (each part is a git run or two), then [`joined`] puts their
//! answers together, so a status takes as long as its slowest part, not their sum. Only what is
//! under the folder is said, each path relative to it; the branch and the operation under way
//! are the repository's.

mod joined;
mod parts;

pub use joined::{Pushed, Said, joined, result};
pub use parts::{Counts, Files, Ignored, Pushing, Underway};

use crate::error::GitError;
use crate::hide::Hide;
use crate::plan::{Answer, Plan, Step, drive};

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::GitStatusResult;

/// What a status is asked to say beside the files.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Asking {
    /// Each file's lines added and removed.
    pub counts: bool,
    /// What git ignores under the folder.
    pub ignored: bool,
}

/// The parts of one status, each an operation of its own that waits on no other.
#[must_use]
pub struct Parts {
    /// The files under the folder and the branch: the part that fails the status.
    pub files: Step<Files>,
    /// The staged lines of each file, when counts are asked.
    pub staged: Option<Step<Counts>>,
    /// The unstaged lines of each file, when counts are asked.
    pub changed: Option<Step<Counts>>,
    /// What git ignores under the folder, when asked.
    pub ignored: Option<Step<Ignored>>,
    /// The merge, rebase or other operation under way.
    pub underway: Step<Underway>,
    /// The remote a push goes to, its address and its default branch.
    pub pushing: Step<Pushing>,
}

/// The status of the folder at `root`, as parts to run side by side.
pub fn status(root: &Root, hide: &Hide, asking: Asking) -> Parts {
    let root = root.as_str();
    Parts {
        files: Files::start(root, hide),
        staged: asking.counts.then(|| Counts::start(root, hide, true)),
        changed: asking.counts.then(|| Counts::start(root, hide, false)),
        ignored: asking.ignored.then(|| Ignored::start(root, hide)),
        underway: Underway::start(root),
        pushing: Pushing::start(root),
    }
}

impl Parts {
    /// Every part driven in turn by `run`, then joined: the shell's side-by-side run, written
    /// once without awaits for tests.
    ///
    /// # Errors
    /// The files part's [`GitError`].
    pub fn drive(self, mut run: impl FnMut(&Plan) -> Answer) -> Result<GitStatusResult, GitError> {
        let files = drive(self.files, &mut run)?;
        let staged = (self.staged.map(|step| drive(step, &mut run))).transpose()?;
        let changed = (self.changed.map(|step| drive(step, &mut run))).transpose()?;
        let ignored = (self.ignored.map(|step| drive(step, &mut run))).transpose()?;
        let underway = drive(self.underway, &mut run)?;
        let pushing = drive(self.pushing, &mut run)?;
        Ok(joined(Said {
            files,
            staged,
            changed,
            ignored: ignored.flatten(),
            underway,
            pushing,
        }))
    }
}
