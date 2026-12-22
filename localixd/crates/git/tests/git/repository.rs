//! Reading a real repository: its status and diffs, each operation driven to its end over the
//! person's own git.

use localixd_contracts::ext::git::{GitFile, GitState};
use localixd_git::{Asking, Diff, Hide, Shown};

use super::support::{FIXED, Repo, entry};
use GitState::{Modified, Renamed, Unmodified, Untracked};

#[test]
fn a_real_repository_its_branch_a_change_a_rename_staged_a_new_file() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    repo.git(&["mv", "old name.txt", "new name.txt"]);
    repo.write("b.txt", "new\n");
    let status = repo
        .status(&repo.root(), &Hide::nothing(), Asking::default())
        .unwrap();
    assert!(status.repository && !status.truncated);
    assert_eq!(status.branch.as_deref(), Some("main"));
    let file = |path: &str, from: Option<&str>, index: GitState, worktree: GitState| GitFile {
        path: path.to_owned(),
        from: from.map(str::to_owned),
        index: index.into(),
        worktree: worktree.into(),
        staged: None,
        changed: None,
    };
    assert_eq!(
        status.files,
        [
            file("a.txt", None, Unmodified, Modified),
            file("new name.txt", Some("old name.txt"), Renamed, Unmodified),
            file("b.txt", None, Untracked, Untracked),
        ]
    );
    let asked: Vec<String> = repo
        .ran
        .borrow()
        .iter()
        .map(|plan| plan.args().skip(FIXED).collect::<Vec<_>>().join(" "))
        .collect();
    // The folder in its repository, its status, the operation under way, the remotes: no more,
    // and nothing that counts or lists what is ignored unless asked.
    assert_eq!(
        asked,
        [
            "rev-parse --show-toplevel --show-prefix",
            "status --porcelain=v2 -z --branch --untracked-files=all -- .",
            "cat-file --batch-check",
            "remote -v",
        ]
    );
}

#[test]
fn a_folder_outside_any_repository_says_so() {
    let folder = Repo::folder();
    let status = folder
        .status(&folder.root(), &Hide::nothing(), Asking::default())
        .unwrap();
    assert!(!status.repository && status.files.is_empty());
}

/// The index is dated back first, so git would have to rewrite it to refresh racy entries, and a
/// plain `git status` (the control) does; the read must leave it as it was.
#[test]
fn reading_the_status_never_writes_the_index() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    let index = repo.path.join(".git/index");
    // The index dated back to 2000 (10 957 days after 1970), so a write now shows in its time on every file system.
    let dated = || {
        let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_hours(262_968);
        let file = std::fs::File::options().write(true).open(&index).unwrap();
        file.set_modified(old).unwrap();
        drop(file);
        std::fs::metadata(&index).unwrap().modified().unwrap()
    };
    let before = dated();
    repo.status(&repo.root(), &Hide::nothing(), Asking::default())
        .unwrap();
    assert_eq!(
        std::fs::metadata(&index).unwrap().modified().unwrap(),
        before
    );
    let before = dated();
    repo.git(&["status", "--porcelain"]);
    assert_ne!(
        std::fs::metadata(&index).unwrap().modified().unwrap(),
        before,
        "the control: git with optional locks refreshes the index"
    );
}

#[test]
fn the_work_tree_the_index_and_a_new_file_as_all_added() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    let diff = |path: &str, staged: bool| {
        let step = Diff::start(
            &repo.root(),
            &entry(path),
            Shown {
                staged,
                ..Shown::default()
            },
            &Hide::nothing(),
        );
        repo.op(step).unwrap().diff
    };
    assert!(diff("a.txt", false).contains("-one\n+two"));
    assert_eq!(diff("a.txt", true), "");
    repo.git(&["add", "a.txt"]);
    assert!(diff("a.txt", true).contains("+two"));
    repo.write("c.txt", "fresh\n");
    assert!(diff("c.txt", false).contains("+fresh"));
}
