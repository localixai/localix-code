//! Repositories found under a project, and the one a path belongs to.

use std::fs;
use std::path::Path;

use super::{DEPTH, discover, owner, split};
use crate::testing::Scratch;

fn repo(root: &Path, folder: &str) {
    fs::create_dir_all(root.join(folder).join(".git")).unwrap();
}

#[test]
fn repositories_are_found_to_three_folders_down_skipping_what_holds_none() {
    let scratch = Scratch::new();
    let root = scratch.path();
    repo(root, "");
    repo(root, "api");
    repo(root, "apps/web");
    repo(root, "a/b/c");
    repo(root, "a/b/c/d");
    // A worktree or a submodule: `.git` is a file.
    fs::create_dir_all(root.join("tools/lint")).unwrap();
    fs::write(
        root.join("tools/lint/.git"),
        "gitdir: ../../.git/modules/lint",
    )
    .unwrap();
    repo(root, "node_modules/dep");
    repo(root, "target/out");
    repo(root, ".cache/thing");
    assert_eq!(DEPTH, 3);
    assert_eq!(
        discover(root),
        ["", "a/b/c", "api", "apps/web", "tools/lint"],
        "the root first, then by name; never under node_modules, target or a hidden folder"
    );
}

#[test]
fn a_folder_with_no_repository_finds_none() {
    let root = Scratch::new();
    fs::create_dir_all(root.path().join("src/deep")).unwrap();
    assert!(discover(root.path()).is_empty());
}

#[test]
fn a_path_belongs_to_the_deepest_repository_holding_it() {
    let scratch = Scratch::new();
    let root = scratch.path();
    repo(root, "");
    repo(root, "api");
    repo(root, "api/vendor/lib");
    fs::create_dir_all(root.join("api/vendor/lib/src")).unwrap();
    assert_eq!(owner(root, "api/src/main.rs"), "api");
    assert_eq!(owner(root, "api/vendor/lib/src/x.rs"), "api/vendor/lib");
    assert_eq!(owner(root, "README.md"), "");
    assert_eq!(owner(root, "docs/a.md"), "");
    assert_eq!(
        split(root, "api/src/main.rs"),
        (root.join("api"), "src/main.rs".to_string())
    );
    assert_eq!(
        split(root, "../api/x"),
        (root.to_path_buf(), "../api/x".to_string()),
        "no path out of the project"
    );
    assert_eq!(
        split(root, "README.md"),
        (root.to_path_buf(), "README.md".to_string())
    );
}
