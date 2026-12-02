//! The repositories of a project as the Git view's band shows them: each by its folder, with
//! its branch and how many paths changed, read with one `git status` each; and which one the
//! view shows: the one the person picked, else the one their session's terminal is in, else the
//! first with changes, else the first. [`Census`] keeps the list true as the disk changes.

use std::collections::BTreeSet;
use std::path::Path;

use serde::Serialize;

use super::nested::{self, discover};
use super::run::Git;
use super::status::{self, Change, Head};

#[path = "census_watch.rs"]
mod watch;

pub(crate) use watch::Census;

/// A repository under a project, as the band and its menu show it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Summary {
    /// Its folder under the project, names joined by `/`; empty for the project's own.
    pub(crate) folder: String,
    /// What the person reads: the folder, or the project folder's name for the root.
    pub(crate) name: String,
    /// The branch it is on; none when detached.
    pub(crate) branch: Option<String>,
    /// How many paths changed, staged or not.
    pub(crate) changes: usize,
}

/// Every repository under the project at `root` (`root` itself when it is in one), read now.
pub(crate) fn survey(root: &Path) -> Vec<Summary> {
    let mut folders = discover(root);
    if folders.first().is_none_or(|first| !first.is_empty()) {
        // The project may be a folder inside a repository whose own folder is above it.
        folders.insert(0, String::new());
    }
    (folders.iter())
        .filter_map(|folder| summary(root, folder))
        .collect()
}

/// Repository `folder` under `root`, read now; none when it is no repository Git can read.
pub(crate) fn summary(root: &Path, folder: &str) -> Option<Summary> {
    let at = root.join(folder);
    let git = Git::find(&at)?;
    let ran = git
        .read(&["rev-parse", "--show-prefix"])
        .ok()
        .filter(|ran| ran.ok)?;
    let prefix = ran.out.lines().next().unwrap_or_default().to_string();
    let args = [
        "status",
        "--porcelain=v2",
        "--branch",
        "-z",
        "--untracked-files=normal",
        "--",
        ".",
    ];
    let said = git.read(&args).ok().filter(|ran| ran.ok)?;
    let mut read = status::parse(&said.out, &prefix);
    not_repos(&at, &mut read.groups.changes);
    let branch = match read.head {
        Head::Branch(name) => Some(name),
        Head::Detached => None,
    };
    let groups = &read.groups;
    Some(Summary {
        folder: folder.to_string(),
        name: named(root, folder),
        branch,
        changes: changed([&groups.conflicts, &groups.staged, &groups.changes]),
    })
}

/// How many paths `groups` hold, each once.
pub(crate) fn changed(groups: [&Vec<Change>; 3]) -> usize {
    let paths: BTreeSet<&str> = (groups.into_iter().flatten())
        .map(|change| change.path.as_str())
        .collect();
    paths.len()
}

/// What the person reads for repository `folder` of the project at `root`.
fn named(root: &Path, folder: &str) -> String {
    match folder {
        "" => (root.file_name().and_then(|name| name.to_str()))
            .unwrap_or("Project")
            .to_string(),
        folder => folder.to_string(),
    }
}

/// `changes` without the folders that are repositories of their own (Git names one untracked,
/// `api/`): each is shown as itself, not as a change of the one around it.
pub(crate) fn not_repos(root: &Path, changes: &mut Vec<Change>) {
    changes.retain(|change| {
        !(change.status == 'U'
            && change.path.ends_with('/')
            && nested::is_repo(&root.join(&change.path)))
    });
}

/// The folder of the repository the view shows among `repos`: `kept` (the person's pick) while
/// it is one, else the deepest holding `terminal` (the session terminal's folder under the
/// project), else the first with changes, else the first; none when there is none.
pub(crate) fn chosen(
    repos: &[Summary],
    kept: Option<&str>,
    terminal: Option<&str>,
) -> Option<String> {
    let known = |folder: &str| repos.iter().any(|repo| repo.folder == folder);
    if let Some(kept) = kept.filter(|kept| known(kept)) {
        return Some(kept.to_string());
    }
    let holds = |folder: &str, path: &str| {
        folder.is_empty() || path == folder || path.starts_with(&format!("{folder}/"))
    };
    let by_terminal = terminal.and_then(|path| {
        (repos.iter())
            .filter(|repo| holds(&repo.folder, path))
            .max_by_key(|repo| repo.folder.len())
    });
    by_terminal
        .or_else(|| repos.iter().find(|repo| repo.changes > 0))
        .or_else(|| repos.first())
        .map(|repo| repo.folder.clone())
}

#[cfg(test)]
#[path = "census_tests.rs"]
mod tests;
