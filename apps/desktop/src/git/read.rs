//! A project's Git state read whole from localixd: the status with each file's lines and what
//! git ignores, the newest branches, and the newest commits (the last one's first line, and
//! whether the upstream has it). Three questions, asked one after another on the project's
//! worker; what they say is put together here.

use std::path::Path;

use super::failure;
use super::log::{self, Commit};
use super::port::{Daemon, Status, Why};
use super::state::{Branch, Head, LastCommit, Picture, Repo, Snapshot, entries, files};
use super::status;

/// At most so many entries are told the side.
const TOLD: usize = 500;
/// At most so many branches are told the side, newest first.
const BRANCHES: usize = 30;

/// The snapshot of the project at `root`, told as `seq`, and what git ignores under it.
pub(super) fn snapshot(
    daemon: &dyn Daemon,
    root: &Path,
    picture: Picture,
    seq: u64,
) -> (Snapshot, Vec<String>) {
    let status = match daemon.status(root, true) {
        Ok(status) => status,
        Err(refusal) => {
            let snap = match refusal.why {
                Why::NotARepository => Snapshot::bare(Repo::None, seq),
                Why::NoGit => Snapshot::bare(Repo::NoGit, seq),
                Why::NothingStaged
                | Why::NoIdentity
                | Why::UnknownBranch
                | Why::WouldOverwrite
                | Why::Stale
                | Why::NoRemote
                | Why::NoCommit
                | Why::Failed
                | Why::Unreached
                | Why::Other => {
                    let mut snap = Snapshot::bare(Repo::Ok, seq);
                    snap.state.error = Some(failure::refused("Status", &refusal));
                    snap
                }
            };
            return (snap, vec![]);
        }
    };
    let branches = (daemon.branches(root))
        .inspect_err(|why| ::log::debug!("git: no branches of {}: {why:?}", root.display()))
        .unwrap_or_default();
    let commits = match status.head {
        Some(_) => (daemon.log(root, log::KEPT))
            .inspect_err(|why| ::log::debug!("git: no commits of {}: {why:?}", root.display()))
            .unwrap_or_default(),
        None => vec![],
    };
    let ignored = status.ignored.clone();
    (made(status, branches, commits, picture, seq), ignored)
}

/// The snapshot `status`, `branches` and `commits` make together.
pub(super) fn made(
    status: Status,
    branches: Vec<Branch>,
    commits: Vec<Commit>,
    picture: Picture,
    seq: u64,
) -> Snapshot {
    let (groups, counted) = status::grouped(&status.files);
    let (told, more) = entries(&groups, &counted, picture, TOLD);
    let mut snap = Snapshot::bare(Repo::Ok, seq);
    let state = &mut snap.state;
    state.head = Head::of(&status);
    state.groups = told;
    state.more = more;
    state.files = files(&groups);
    state.operation = status.operation;
    state.branches = branches.into_iter().take(BRANCHES).collect();
    state.remote = status.remote.is_some();
    state.last_commit = (status.head.as_ref().zip(commits.first())).map(|(_, last)| LastCommit {
        summary: last.subject.clone(),
        pushed: status.upstream.is_some() && status.ahead == 0,
    });
    snap.commits = commits;
    snap.default_branch = status.default_branch;
    snap.remote = status.remote;
    snap.groups = groups;
    snap
}

#[cfg(test)]
#[path = "read_tests.rs"]
mod tests;
