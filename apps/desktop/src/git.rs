//! A project's Git checkout as the window shows it and the person changes it: what is staged,
//! changed and in conflict, the branch and how far it is from its upstream, and the operations
//! the Git view and a diff tab ask for (stage, unstage, discard, commit, a change block staged
//! or reverted, branches, fetch, pull, push).
//!
//! Git itself is localixd's: it reads and changes a folder's repository for every client of
//! the person's machine, and the window asks it through one port (`port.rs`), which the desk
//! serves over its connection and the tests serve themselves. What is left here is the window's
//! own: the status put in the side's groups (`status.rs`), the state the side is told
//! (`state.rs`), an operation from a page's words and the change it asks (`op.rs`), what is
//! asked first (`asks.rs`), a refusal in the person's words (`failure.rs`), a change block as
//! the page saw it (`hunk.rs`), which changes on disk matter (`filter.rs`), a commit's time
//! (`log.rs`), a snapshot put together (`read.rs`), a file's comparison as a diff tab draws it
//! (`diff.rs`), what a chat attaches (`gather.rs`, its cut pure), an operation done (`act.rs`),
//! the repositories under a project (`census.rs`, `nested.rs`), and the one worker per project
//! that does them in order and reads again as the disk changes (`repo.rs`). It knows nothing
//! of the window or the desk: they hold a [`Repo`] while something of the project is in sight,
//! and are told each [`Snapshot`].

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
mod op;
pub(crate) mod port;
mod read;
mod repo;
mod state;
mod status;

pub(crate) use act::{Act, Hunk, HunkAction};
pub(crate) use asks::Confirm;
pub(crate) use diff::model;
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
