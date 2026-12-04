//! What the side's Git view is told of a project (`Git(project, state)`), in the contract's
//! words, and the snapshot a read leaves behind: that state, every entry (the state tells at
//! most 500), and what an operation is checked against.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::Serialize;

use super::log::Commit;
use super::numstat::Counts;
use super::status::{self, Change, Groups, Porcelain};

/// A file's picture by its name, as the window's file view draws it (`rust`, `markdown`).
pub(crate) type Picture = fn(&str) -> &'static str;
/// A picture by its name as its whole SVG text, for a page to parse as data.
pub(crate) type Drawing = fn(&str) -> Option<&'static str>;

/// What the project's folder is to Git.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Repo {
    Ok,
    /// Not a repository.
    None,
    /// Git is not installed where the login shell looks.
    NoGit,
}

/// An operation Git is in the middle of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Operation {
    Merge,
    Rebase,
    CherryPick,
    Revert,
}

/// A path of a group as the side draws it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Entry {
    pub(crate) path: String,
    pub(crate) from: Option<String>,
    pub(crate) status: String,
    pub(crate) picture: &'static str,
    pub(crate) added: Option<u32>,
    pub(crate) removed: Option<u32>,
}

/// A local branch, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Branch {
    pub(crate) name: String,
    pub(crate) current: bool,
}

/// The last commit: its first line, and whether the upstream has it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct LastCommit {
    pub(crate) summary: String,
    pub(crate) pushed: bool,
}

/// Why the last operation failed, in the person's words, with Git's own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Failure {
    pub(crate) title: String,
    /// Git's own `error:` or `fatal:` line.
    pub(crate) line: String,
    /// What Git said, its last 200 lines.
    pub(crate) output: String,
    pub(crate) hint: Option<String>,
}

/// Where HEAD is and how far its upstream.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub(crate) struct Head {
    pub(crate) branch: Option<String>,
    pub(crate) head: Option<String>,
    pub(crate) detached: bool,
    pub(crate) upstream: Option<String>,
    pub(crate) ahead: u32,
    pub(crate) behind: u32,
}

impl Head {
    pub(super) fn of(read: &Porcelain) -> Self {
        let branch = match &read.head {
            status::Head::Branch(name) => Some(name.clone()),
            status::Head::Detached => None,
        };
        Self {
            detached: branch.is_none(),
            branch,
            head: read.oid.clone(),
            upstream: read.upstream.clone(),
            ahead: read.ahead,
            behind: read.behind,
        }
    }
}

/// The groups as told: at most so many entries in all.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub(crate) struct Told {
    pub(crate) conflicts: Vec<Entry>,
    pub(crate) staged: Vec<Entry>,
    pub(crate) changes: Vec<Entry>,
}

/// The side's state of a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct State {
    pub(crate) seq: u64,
    pub(crate) repo: Repo,
    #[serde(flatten)]
    pub(crate) head: Head,
    pub(crate) remote: bool,
    pub(crate) operation: Option<Operation>,
    pub(crate) last_commit: Option<LastCommit>,
    pub(crate) branches: Vec<Branch>,
    #[serde(flatten)]
    pub(crate) groups: Told,
    pub(crate) more: usize,
    /// How many files are uncommitted, each once ([`files`]): what the status bar and a chat's
    /// changes chip say, so the two never differ.
    pub(crate) files: usize,
    pub(crate) busy: Option<&'static str>,
    pub(crate) error: Option<Failure>,
}

impl State {
    /// A state with nothing in it but what the folder is to Git.
    pub(super) fn of(repo: Repo, seq: u64) -> Self {
        Self {
            seq,
            repo,
            head: Head::default(),
            remote: false,
            operation: None,
            last_commit: None,
            branches: vec![],
            groups: Told::default(),
            more: 0,
            files: 0,
            busy: None,
            error: None,
        }
    }
}

/// The counts of each group's files, by path.
#[derive(Debug, Clone, Default)]
pub(super) struct Counted {
    pub(super) staged: BTreeMap<String, Counts>,
    pub(super) tree: BTreeMap<String, Counts>,
    pub(super) untracked: BTreeMap<String, Counts>,
}

/// How many files `groups` hold, in conflict, staged or changed, each once: a file staged and
/// changed again is one.
pub(super) fn files(groups: &Groups) -> usize {
    let all = (groups.conflicts.iter())
        .chain(&groups.staged)
        .chain(&groups.changes);
    let paths: std::collections::BTreeSet<&str> = all.map(|change| change.path.as_str()).collect();
    paths.len()
}

/// The groups as told, at most `most` entries in all (conflicts first, then staged, then
/// changes), and how many more there are.
pub(super) fn entries(
    groups: &Groups,
    counted: &Counted,
    picture: Picture,
    most: usize,
) -> (Told, usize) {
    let mut left = most;
    let mut take = |group: &[Change], counts: &dyn Fn(&Change) -> Counts| {
        let told: Vec<Entry> = (group.iter().take(left))
            .map(|change| entry(change, counts(change), picture))
            .collect();
        left -= told.len();
        told
    };
    let none = |_: &Change| Counts::default();
    let staged = |change: &Change| counts_of(&counted.staged, &change.path);
    let tree = |change: &Change| match change.status {
        'U' => counts_of(&counted.untracked, &change.path),
        _ => counts_of(&counted.tree, &change.path),
    };
    let told = Told {
        conflicts: take(&groups.conflicts, &none),
        staged: take(&groups.staged, &staged),
        changes: take(&groups.changes, &tree),
    };
    let all = groups.conflicts.len() + groups.staged.len() + groups.changes.len();
    (told, all.saturating_sub(most))
}

fn counts_of(counts: &BTreeMap<String, Counts>, path: &str) -> Counts {
    counts.get(path).copied().unwrap_or_default()
}

fn entry(change: &Change, counts: Counts, picture: Picture) -> Entry {
    let name = change.path.rsplit('/').next().unwrap_or(&change.path);
    Entry {
        path: change.path.clone(),
        from: change.from.clone(),
        status: change.status.to_string(),
        picture: picture(name),
        added: counts.added,
        removed: counts.removed,
    }
}

/// What a read leaves: the state told, every entry, and what an operation needs beside them.
#[derive(Debug, Clone)]
pub(crate) struct Snapshot {
    pub(crate) state: State,
    /// Every entry, not only those told.
    pub(crate) groups: Groups,
    /// The branch `origin/HEAD` names (`main`), when the remote said one.
    pub(crate) default_branch: Option<String>,
    /// The remote a branch with no upstream is published to (`origin`, else the first).
    pub(crate) remote: Option<String>,
    /// The repository's own folder (`.git`, or a worktree's own under the main one).
    pub(crate) git_dir: Option<PathBuf>,
    /// The newest commits of HEAD, newest first; none before the first.
    pub(crate) commits: Vec<Commit>,
}

impl Snapshot {
    /// A snapshot of a folder that is no repository, or where Git is not installed.
    pub(super) fn bare(repo: Repo, seq: u64) -> Self {
        Self {
            state: State::of(repo, seq),
            groups: Groups::default(),
            default_branch: None,
            remote: None,
            git_dir: None,
            commits: vec![],
        }
    }

    /// How many files Git holds uncommitted: in conflict, staged or changed, each once.
    pub(crate) fn uncommitted(&self) -> usize {
        files(&self.groups)
    }

    /// Whether the folder is a repository Git reads.
    pub(crate) fn is_repo(&self) -> bool {
        self.state.repo == Repo::Ok
    }

    /// The lines the uncommitted changes add and take away, staged and not; none when more
    /// files changed than were told, whose sum would be short. A file Git counts no lines of (a
    /// picture) adds none.
    pub(crate) fn lines(&self) -> Option<(u64, u64)> {
        let told = &self.state.groups;
        let all = (told.conflicts.iter())
            .chain(&told.staged)
            .chain(&told.changes);
        (self.state.more == 0).then(|| {
            all.fold((0, 0), |(added, removed), entry| {
                let count = |lines: Option<u32>| u64::from(lines.unwrap_or(0));
                (added + count(entry.added), removed + count(entry.removed))
            })
        })
    }
}

#[cfg(test)]
#[path = "state_tests.rs"]
mod tests;
