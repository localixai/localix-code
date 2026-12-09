//! The Git repositories under a project's folder: a folder opened as a workspace often holds
//! several side by side (`api/`, `web/`), or one inside another. localixd finds them, a bounded
//! walk a few folders down ([`DEPTH`]) past what never holds one of the person's own; here a
//! path under the project is given to the deepest of them holding it: a diff of
//! `api/src/main.rs` is `src/main.rs` of `api`'s.

use std::path::{Path, PathBuf};

use super::port::Daemon;

/// How many folders under the project localixd looks for a repository.
pub(crate) const DEPTH: usize = 3;

/// The folder, among `repos` (folders under the project, `""` its own), of the deepest
/// repository holding `path`; `""` when it is the root's or none's.
pub(crate) fn owner(repos: &[String], path: &str) -> String {
    let holds = |folder: &&String| {
        !folder.is_empty()
            && (path.starts_with(folder.as_str()))
            && path.as_bytes().get(folder.len()) == Some(&b'/')
    };
    (repos.iter().filter(holds))
        .max_by_key(|folder| folder.len())
        .cloned()
        .unwrap_or_default()
}

/// The repository's folder that holds `path` (under `root`), and `path` under it; `root` and
/// `path` as they are when `path` is no plain path under it or localixd lists none.
pub(crate) fn split(daemon: &dyn Daemon, root: &Path, path: &str) -> (PathBuf, String) {
    if !super::relative(path) {
        return (root.to_path_buf(), path.to_owned());
    }
    let repos = (daemon.repositories(root))
        .inspect_err(|why| log::debug!("git: no repositories under {}: {why:?}", root.display()))
        .unwrap_or_default();
    let folder = owner(&repos, path);
    match path.strip_prefix(folder.as_str()) {
        Some(inner) if !folder.is_empty() => {
            (root.join(&folder), inner.trim_start_matches('/').to_owned())
        }
        _ => (root.to_path_buf(), path.to_owned()),
    }
}

#[cfg(test)]
#[path = "nested_tests.rs"]
mod tests;
