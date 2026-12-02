//! The Git repositories under a project's folder: a folder opened as a workspace often holds
//! several side by side (`api/`, `web/`), or one inside another. They are looked for a few
//! folders down (at most [`DEPTH`]), past what never holds one of the person's own
//! (`node_modules`, `target`, a hidden folder), and only so many folders are looked into, so a
//! huge tree costs a bounded walk. A folder is a repository when it holds `.git`, a folder or
//! the file a worktree or a submodule has.
//!
//! A path under the project belongs to the deepest repository holding it: a diff of
//! `api/src/main.rs` is `src/main.rs` of `api`'s.

use std::path::{Path, PathBuf};

/// How many folders under the project a repository is looked for.
pub(crate) const DEPTH: usize = 3;
/// At most so many repositories are told.
pub(crate) const MOST: usize = 32;
/// At most so many folders are looked into.
const LOOKED: usize = 4000;
/// Folders that hold what a tool made, never a repository of the person's.
const SKIPPED: [&str; 2] = ["node_modules", "target"];

/// Whether `folder` is a repository's own folder: it holds `.git`.
pub(crate) fn is_repo(folder: &Path) -> bool {
    folder.join(".git").symlink_metadata().is_ok()
}

/// The repositories under `root`, each by its folder under it (`""` for the root itself,
/// `apps/web`): the root first, then by name.
pub(crate) fn discover(root: &Path) -> Vec<String> {
    let mut found = vec![];
    if is_repo(root) {
        found.push(String::new());
    }
    let mut nested = vec![];
    let mut looked = 0;
    let mut level = vec![(root.to_path_buf(), String::new())];
    for _ in 0..DEPTH {
        let mut next = vec![];
        for (folder, rel) in level {
            let Ok(entries) = std::fs::read_dir(&folder) else {
                continue;
            };
            let mut names: Vec<String> = (entries.flatten())
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .filter_map(|entry| entry.file_name().into_string().ok())
                .filter(|name| !name.starts_with('.') && !SKIPPED.contains(&name.as_str()))
                .collect();
            names.sort();
            for name in names {
                looked += 1;
                if looked > LOOKED {
                    break;
                }
                let path = folder.join(&name);
                let rel = if rel.is_empty() {
                    name
                } else {
                    format!("{rel}/{name}")
                };
                if is_repo(&path) {
                    nested.push(rel.clone());
                }
                next.push((path, rel));
            }
        }
        level = next;
    }
    nested.sort();
    found.extend(nested);
    found.truncate(MOST);
    found
}

/// The folder (under `root`) of the deepest repository holding `path` (under `root`, names
/// joined by `/`); `""` when it is the root's or none's.
pub(crate) fn owner(root: &Path, path: &str) -> String {
    let mut parts: Vec<&str> = path.split('/').collect();
    parts.pop();
    while !parts.is_empty() {
        let folder = parts.join("/");
        if is_repo(&root.join(&folder)) {
            return folder;
        }
        parts.pop();
    }
    String::new()
}

/// The repository's folder that holds `path` (under `root`), and `path` under it; `root` and
/// `path` as they are when `path` is no plain path under it.
pub(crate) fn split(root: &Path, path: &str) -> (PathBuf, String) {
    let folder = match super::relative(path) {
        true => owner(root, path),
        false => String::new(),
    };
    if folder.is_empty() {
        return (root.to_path_buf(), path.to_string());
    }
    let inner = (path.strip_prefix(folder.as_str()))
        .unwrap_or(path)
        .trim_start_matches('/')
        .to_string();
    (root.join(folder), inner)
}

#[cfg(test)]
#[path = "nested_tests.rs"]
mod tests;
