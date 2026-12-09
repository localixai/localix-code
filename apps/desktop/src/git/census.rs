//! The repositories of a project as the Git view's band shows them: each by its folder, with
//! its branch and how many paths changed, read from localixd's list and one status each; and
//! which one the
//! view shows: the one the person picked, else the one their session's terminal is in, else the
//! first with changes, else the first. [`Census`] keeps the list true as the disk changes.

use std::collections::BTreeSet;
use std::path::Path;

use serde::Serialize;

use super::port::Daemon;
use super::status::{self, Change};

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
pub(crate) fn survey(daemon: &dyn Daemon, root: &Path) -> Vec<Summary> {
    let folders = listed(daemon, root);
    (folders.iter())
        .filter_map(|folder| summary(daemon, root, folder))
        .collect()
}

/// The folders of the repositories localixd lists under `root`, the root's own first even when
/// its repository's folder is above it.
pub(crate) fn listed(daemon: &dyn Daemon, root: &Path) -> Vec<String> {
    let mut folders = (daemon.repositories(root))
        .inspect_err(|why| log::debug!("git: no repositories under {}: {why:?}", root.display()))
        .unwrap_or_default();
    folders.retain(|folder| !folder.is_empty());
    folders.insert(0, String::new());
    folders
}

/// Repository `folder` under `root`, read now; none when it is no repository git can read.
pub(crate) fn summary(daemon: &dyn Daemon, root: &Path, folder: &str) -> Option<Summary> {
    let status = daemon.status(&root.join(folder), false).ok()?;
    let (groups, _) = status::grouped(&status.files);
    Some(Summary {
        folder: folder.to_string(),
        name: named(root, folder),
        branch: status.branch,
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
