//! Tests of `filter`: Git's own busywork and what it ignores wake nothing; the index, refs,
//! the work tree and a `.gitignore` do.

use super::{Heard, heard};

#[test]
fn gits_busywork_and_what_it_ignores_wake_nothing() {
    let ignored = ["target/".to_string(), "debug.log".to_string()];
    for quiet in [
        ".git/objects/ab/cdef",
        ".git/logs/HEAD",
        ".git/lfs/tmp/x",
        ".git/hooks/pre-commit",
        ".git/fsmonitor--daemon/cookies/1",
        ".git/index.lock",
        ".git/refs/heads/main.lock",
        ".git/COMMIT_EDITMSG",
        ".git/FETCH_HEAD",
        ".git/ORIG_HEAD",
        "src/.DS_Store",
        "target",
        "target/debug/app",
        "debug.log",
        // A repository inside the project's is its own: its Git's work is none of this one's.
        "api/.git/index",
        "apps/web/.git/refs/heads/main",
    ] {
        assert_eq!(heard(quiet, &ignored), Heard::Nothing, "{quiet}");
    }
}

#[test]
fn the_index_refs_and_the_work_tree_are_changes() {
    let ignored = ["target/".to_string()];
    for change in [
        ".git/index",
        ".git/HEAD",
        ".git/refs/heads/main",
        ".git/MERGE_HEAD",
        ".git/rebase-merge/done",
        "src/main.rs",
        "targets.rs",
        "",
    ] {
        assert_eq!(heard(change, &ignored), Heard::Change, "{change}");
    }
    assert_eq!(heard("app/.gitignore", &ignored), Heard::Ignores);
    assert_eq!(heard(".git/info/exclude", &ignored), Heard::Ignores);
}
