//! `_ai.localix/git/repositories`: the repositories under a folder. A folder opened as a
//! workspace often holds several side by side (`api/`, `web/`), or one inside another. They are
//! looked for a few folders down ([`GIT_REPOSITORY_DEPTH`]), past what never holds a person's own (a hidden
//! folder, `node_modules`, `target`) and the daemon's own folder, and only so many folders are
//! looked into ([`LOOKED`]), so a huge tree costs a bounded walk. A folder is a repository when it
//! holds `.git`: a folder, or the file a worktree or a submodule has. Links are not followed.
//! A root that is the person's home or holds it is looked at alone, by the rule a file search
//! keeps (`localixd_files::listing::walks_below`): below a home lie the person's media and other
//! apps' data, which a system guards with a question of its own that a look for `.git` in each
//! folder would make it ask.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{GIT_REPOSITORIES, GIT_REPOSITORY_DEPTH, GitRepositoriesResult};
use localixd_files::listing::walks_below;
use localixd_git::Hide;

/// How many folders are looked into at most.
const LOOKED: usize = 4000;
/// Folders that never hold a repository of the person's own.
const SKIPPED: [&str; 2] = ["node_modules", "target"];

/// The repositories under `root`, by their folders relative to it (`""` the root itself) in the
/// order of their paths; read on a blocking thread. `home` is the person's home by its real path,
/// none when the system names none.
pub(super) async fn under(
    root: &Root,
    hide: &Hide,
    home: Option<Arc<Path>>,
) -> GitRepositoriesResult {
    let (root, hide) = (PathBuf::from(root.as_str()), hide.clone());
    tokio::task::spawn_blocking(move || walk(&root, &hide, home.as_deref()))
        .await
        .unwrap_or_else(|_| GitRepositoriesResult {
            repositories: Vec::new(),
            truncated: true,
            meta: None,
        })
}

/// The walk itself, breadth first; no further than `root` itself when it is `home` or holds it.
fn walk(root: &Path, hide: &Hide, home: Option<&Path>) -> GitRepositoriesResult {
    let base = root.to_string_lossy();
    let mut found = Vec::new();
    if holds_git(root) {
        found.push(String::new());
    }
    let below = walks_below(root, home);
    let mut level = if below {
        vec![(root.to_path_buf(), String::new())]
    } else {
        Vec::new()
    };
    let mut looked = 0_usize;
    let mut truncated = false;
    'walk: for _ in 0..GIT_REPOSITORY_DEPTH {
        let mut next = Vec::new();
        for (folder, rel) in level {
            let Ok(entries) = std::fs::read_dir(&folder) else {
                continue;
            };
            let mut names: Vec<String> = entries
                .flatten()
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .filter_map(|entry| entry.file_name().into_string().ok())
                .filter(|name| !name.starts_with('.') && !SKIPPED.contains(&name.as_str()))
                .collect();
            names.sort();
            for name in names {
                let rel = if rel.is_empty() {
                    name
                } else {
                    format!("{rel}/{name}")
                };
                if hide.covers(&base, &rel) {
                    continue;
                }
                looked += 1;
                if looked > LOOKED {
                    truncated = true;
                    break 'walk;
                }
                let path = root.join(&rel);
                if holds_git(&path) {
                    found.push(rel.clone());
                }
                next.push((path, rel));
            }
        }
        level = next;
    }
    found.sort();
    if found.len() > GIT_REPOSITORIES {
        found.truncate(GIT_REPOSITORIES);
        truncated = true;
    }
    GitRepositoriesResult {
        repositories: found,
        truncated,
        meta: None,
    }
}

/// Whether `folder` holds `.git`, a folder or a file.
fn holds_git(folder: &Path) -> bool {
    std::fs::symlink_metadata(folder.join(".git")).is_ok_and(|meta| meta.is_dir() || meta.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(dirs: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for path in dirs {
            std::fs::create_dir_all(dir.path().join(path)).unwrap();
        }
        dir
    }

    #[test]
    fn the_root_first_then_each_below_in_order_past_hidden_and_skipped_folders() {
        let dir = tree(&[
            ".git",
            "web/.git",
            "api/.git",
            "api/vendor/lib/.git",
            "node_modules/x/.git",
            ".cache/y/.git",
            "a/b/c/d/.git",
        ]);
        std::fs::write(dir.path().join("api/wt"), "").unwrap();
        std::fs::create_dir_all(dir.path().join("wt")).unwrap();
        std::fs::write(dir.path().join("wt/.git"), "gitdir: elsewhere").unwrap();
        let found = walk(dir.path(), &Hide::nothing(), None);
        assert_eq!(
            found.repositories,
            ["", "api", "api/vendor/lib", "web", "wt"]
        );
        assert!(!found.truncated);
    }

    #[test]
    fn the_daemons_own_folder_is_not_looked_into() {
        let dir = tree(&["home/.git", "work/.git"]);
        let home = dir.path().join("home").to_string_lossy().into_owned();
        let hide = Hide::new([home], crate::platform::paths());
        assert_eq!(walk(dir.path(), &hide, None).repositories, ["work"]);
    }

    #[test]
    fn a_root_that_is_the_home_is_looked_at_alone() {
        let dir = tree(&[".git", "Documents/work/.git", "code/.git"]);
        let found = walk(dir.path(), &Hide::nothing(), Some(dir.path()));
        assert_eq!(found.repositories, [""]);
        assert!(!found.truncated);
    }

    #[test]
    fn a_root_that_holds_the_home_is_looked_at_alone() {
        let dir = tree(&["me/code/.git", "shared/.git"]);
        let home = dir.path().join("me");
        let found = walk(dir.path(), &Hide::nothing(), Some(&home));
        assert_eq!(found.repositories, Vec::<String>::new());
    }

    #[test]
    fn a_project_inside_the_home_is_walked_whole() {
        let dir = tree(&["code/shop/.git", "code/shop/web/.git"]);
        let root = dir.path().join("code/shop");
        let found = walk(&root, &Hide::nothing(), Some(dir.path()));
        assert_eq!(found.repositories, ["", "web"]);
    }

    #[test]
    fn past_the_folders_it_may_look_into_nothing_more_is_found() {
        let names: Vec<String> = (0..LOOKED).map(|n| format!("d{n:04}")).collect();
        let dir = tree(&names.iter().map(String::as_str).collect::<Vec<_>>());
        for late in ["d0000/in/.git", "z/.git"] {
            std::fs::create_dir_all(dir.path().join(late)).unwrap();
        }
        std::fs::create_dir(dir.path().join("d3999/.git")).unwrap();
        let found = walk(dir.path(), &Hide::nothing(), None);
        assert_eq!(found.repositories, ["d3999"]);
        assert!(found.truncated);
    }

    #[test]
    fn no_more_than_the_contract_allows() {
        let names: Vec<String> = (0..GIT_REPOSITORIES + 3)
            .map(|n| format!("r{n:03}/.git"))
            .collect();
        let dir = tree(&names.iter().map(String::as_str).collect::<Vec<_>>());
        let found = walk(dir.path(), &Hide::nothing(), None);
        assert_eq!(found.repositories.len(), GIT_REPOSITORIES);
        assert!(found.truncated);
    }
}
