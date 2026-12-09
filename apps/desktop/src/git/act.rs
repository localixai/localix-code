//! An operation done: the change it is asked of localixd, which runs git and moves an untracked
//! file a discard takes to the person's trash. A change block is applied by localixd only where
//! the page saw it; when it is not there, nothing is done and the page is told the comparison
//! again.

use std::path::Path;

use serde::Deserialize;

use super::failure;
use super::hunk::Block;
use super::op::{Checked, doing};
use super::port::{Daemon, Doing, Why};
use super::state::Failure;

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

impl HunkAction {
    /// What the side shows as busy meanwhile, and its title in a failure.
    fn words(self) -> (&'static str, &'static str) {
        match self {
            Self::Stage => ("stage", "Stage"),
            Self::Unstage => ("unstage", "Unstage"),
            Self::Revert => ("discard", "Discard"),
        }
    }
}

/// A change block of one file to stage, unstage or revert.
pub(crate) struct Hunk {
    pub(crate) action: HunkAction,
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
    Op(Checked),
    Hunk(Hunk),
}

impl Act {
    /// What the side shows as busy meanwhile.
    pub(super) fn busy(&self) -> &'static str {
        match self {
            Self::Op(checked) => checked.busy(),
            Self::Hunk(hunk) => hunk.action.words().0,
        }
    }
}

/// `act` done in the project at `root` by `daemon`.
pub(super) fn act(daemon: &dyn Daemon, root: &Path, act: Act) -> Result<(), Failure> {
    match act {
        Act::Op(checked) => match doing(&checked) {
            Some(doing) => (daemon.change(root, &doing))
                .map_err(|refusal| failure::refused(checked.title(), &refusal)),
            None => Ok(()),
        },
        Act::Hunk(hunk) => {
            let title = hunk.action.words().1;
            let doing = Doing::Apply {
                path: hunk.path,
                from: hunk.from,
                action: hunk.action,
                block: hunk.block,
            };
            match daemon.change(root, &doing) {
                Ok(()) => Ok(()),
                Err(refusal) if refusal.why == Why::Stale => {
                    (hunk.stale)();
                    Ok(())
                }
                Err(refusal) => Err(failure::refused(title, &refusal)),
            }
        }
    }
}
