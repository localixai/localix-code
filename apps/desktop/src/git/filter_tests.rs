//! Tests of `filter`: the work tree's folders matter, what git ignores and a repository inside
//! the project's do not.

use super::matters;

#[test]
fn the_work_trees_folders_matter() {
    let ignored = ["target/".to_owned(), "debug.log".to_owned()];
    for dir in ["", "src", "src/deep/er", "targets", "target-x/y"] {
        assert!(matters(dir, &ignored), "{dir}");
    }
}

#[test]
fn what_git_ignores_and_a_nested_repositorys_own_folder_do_not() {
    let ignored = ["target/".to_owned(), "web/dist/".to_owned()];
    for dir in [
        "target",
        "target/debug/deps",
        "web/dist",
        "web/dist/assets",
        "api/.git",
        "api/.git/refs/heads",
        ".git",
    ] {
        assert!(!matters(dir, &ignored), "{dir}");
    }
}
