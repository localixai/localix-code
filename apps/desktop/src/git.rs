//! A project's Git checkout as the window shows it and the person changes it: what is staged,
//! changed and in conflict, the branch and how far it is from its upstream, and the operations
//! the Git view and a diff tab ask for (stage, unstage, discard, commit, a change block staged
//! or reverted, branches, fetch, pull, push).
//!
//! What can be pure is pure and tested from real Git output: the status read (`status.rs`),
//! the line counts beside it (`numstat.rs`), the newest commits (`log.rs`), the state the side
//! is told (`state.rs`), an operation from a page's words and the commands it runs (`op.rs`),
//! what is asked first (`asks.rs`), a failure in the person's words (`failure.rs`), one change
//! block as a patch of its own (`hunk.rs`), and which changes on disk matter (`filter.rs`). The
//! rest is thin: Git run with the login shell's PATH and a deadline (`run.rs`), a snapshot read
//! (`read.rs`), a file's comparison read (`diff.rs`), what a chat attaches of the changes or a
//! commit (`gather.rs`, its cut pure), an operation done (`act.rs`), and the one worker per
//! project that does them in order and reads again as the disk changes (`repo.rs`). It knows
//! nothing of the window or the desk: they hold a [`Repo`] while something of the project is
//! in sight, and are told each [`Snapshot`].

mod act;
pub(crate) mod asks;
pub(crate) mod census;
mod diff;
mod failure;
mod filter;
pub(crate) mod gather;
mod hunk;
mod line;
mod log;
pub(crate) mod nested;
mod numstat;
mod op;
mod read;
mod repo;
mod run;
mod state;
mod status;

pub(crate) use act::{Act, Hunk, HunkAction, Trash};
pub(crate) use asks::Confirm;
pub(crate) use diff::{Section, model};
pub(crate) use hunk::Block;
pub(crate) use log::Commit;
pub(crate) use op::{Checked, Op, check};
pub(crate) use repo::{Listening, Repo};
pub(crate) use state::{Drawing, Picture, Snapshot};

/// Whether `path` is a path under a project as a page names one: not empty, and only plain
/// names joined by `/` (no root, no `.` or `..`).
pub(crate) fn relative(path: &str) -> bool {
    !path.is_empty()
        && std::path::Path::new(path)
            .components()
            .all(|part| matches!(part, std::path::Component::Normal(_)))
        && !path
            .split('/')
            .any(|name| name.is_empty() || name == "." || name == "..")
}
