//! What a client reads of a repository beyond the files' states, on a real repository: a
//! folder's counts, the operation under way, the remote a push goes to and what is ignored; a
//! diff with the whole file and a staged rename; a block staged, unstaged and reverted, or
//! refused once it moved; the changes as one patch and a commit as git shows it.

use localixd_contracts::ext::git::{
    GitBlock, GitBlockAction, GitErrorKind, GitLines, GitOperation, PatchOf,
};
use localixd_contracts::wire::Count;
use localixd_git::{Apply, Asking, Diff, Hide, Patch, Show, Shown};

use crate::support::{Repo, entry, kind, root};

fn lines(added: u64, removed: u64) -> GitLines {
    GitLines {
        added: Count::new(added).unwrap(),
        removed: Count::new(removed).unwrap(),
    }
}

fn block(old: (u64, u64), new: (u64, u64), lines: &[&str]) -> GitBlock {
    let n = |n: u64| Count::new(n).unwrap();
    GitBlock {
        old_start: n(old.0),
        old_lines: n(old.1),
        new_start: n(new.0),
        new_lines: n(new.1),
        lines: lines.iter().map(ToString::to_string).collect(),
    }
}

#[test]
fn a_folders_status_counts_its_lines_and_says_what_it_ignores() {
    let repo = Repo::committed();
    repo.write("app/.gitignore", "*.log\n");
    repo.write("app/x.txt", "1\n2\n");
    repo.git(&["add", "app"]);
    repo.git(&["commit", "-q", "-m", "app"]);
    repo.write("app/x.txt", "1\nTWO\n3\n");
    repo.write("app/new.txt", "a\nb\nc");
    repo.write("app/run.log", "noise\n");
    repo.write("a.txt", "outside\n");
    repo.git(&["remote", "add", "fork", "https://example.com/r.git"]);
    let asking = Asking {
        counts: true,
        ignored: true,
    };
    let status = repo
        .status(&root(&repo.path.join("app")), &Hide::nothing(), asking)
        .unwrap();
    let mut files: Vec<(String, Option<GitLines>)> = (status.files.iter())
        .map(|file| (file.path.clone(), file.changed))
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    // The untracked file's lines are the shell's to count: git counts none.
    assert_eq!(
        files,
        [
            ("new.txt".to_owned(), None),
            ("x.txt".to_owned(), Some(lines(2, 1)))
        ]
    );
    assert_eq!(status.ignored.as_deref(), Some(&["run.log".to_owned()][..]));
    assert_eq!(status.remote.as_deref(), Some("fork"));
    assert_eq!(status.operation, None);
}

#[test]
fn a_merge_under_way_is_said() {
    let repo = Repo::committed();
    repo.git(&["switch", "-q", "-c", "other"]);
    repo.write("a.txt", "theirs\n");
    repo.git(&["commit", "-q", "-am", "theirs"]);
    repo.git(&["switch", "-q", "main"]);
    repo.write("a.txt", "ours\n");
    repo.git(&["commit", "-q", "-am", "ours"]);
    let _conflict = std::process::Command::new("git")
        .args(["-C", repo.path.to_str().unwrap(), "merge", "-q", "other"])
        .output();
    let status = repo
        .status(&repo.root(), &Hide::nothing(), Asking::default())
        .unwrap();
    assert_eq!(
        status.operation.and_then(|kind| kind.get()),
        Some(GitOperation::Merge)
    );
}

#[test]
fn a_diff_with_the_whole_file_and_a_staged_rename() {
    let repo = Repo::committed();
    repo.write("a.txt", "one\ntwo\n");
    let whole = Shown {
        whole: true,
        ..Shown::default()
    };
    let diff = repo
        .op(Diff::start(
            &repo.root(),
            &entry("a.txt"),
            whole,
            &Hide::nothing(),
        ))
        .unwrap();
    assert!(diff.diff.contains(" one\n+two"), "{}", diff.diff);
    repo.git(&["mv", "old name.txt", "new name.txt"]);
    let renamed = Shown {
        staged: true,
        from: Some(entry("old name.txt")),
        ..Shown::default()
    };
    let diff = repo
        .op(Diff::start(
            &repo.root(),
            &entry("new name.txt"),
            renamed,
            &Hide::nothing(),
        ))
        .unwrap();
    assert!(
        diff.diff.contains("rename from old name.txt"),
        "{}",
        diff.diff
    );
}

#[test]
fn a_block_is_staged_unstaged_and_reverted_and_refused_once_it_moved() {
    let repo = Repo::committed();
    repo.write("a.txt", "ONE\n");
    let changed = block((1, 1), (1, 1), &["-one", "+ONE"]);
    let apply = |action, block: &GitBlock| {
        repo.op(Apply::start(
            &repo.root(),
            (&entry("a.txt"), None),
            action,
            block.clone(),
            &Hide::nothing(),
        ))
    };
    apply(GitBlockAction::Stage, &changed).unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "a.txt\n");
    apply(GitBlockAction::Unstage, &changed).unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
    let moved = block((2, 1), (2, 1), &["-one", "+ONE"]);
    assert_eq!(
        kind(apply(GitBlockAction::Stage, &moved)),
        GitErrorKind::Stale
    );
    apply(GitBlockAction::Revert, &changed).unwrap();
    assert_eq!(repo.read("a.txt").as_deref(), Some("one\n"));
}

#[test]
fn the_changes_as_one_patch_and_a_commit_as_git_shows_it() {
    let repo = Repo::new(true);
    repo.write("a.txt", "one\n");
    repo.git(&["add", "a.txt"]);
    repo.write("b.txt", "new\n");
    // Before the first commit the patch is against nothing.
    let patch = repo
        .op(Patch::start(
            &repo.root(),
            PatchOf::WorkTree,
            &Hide::nothing(),
        ))
        .unwrap();
    assert!(patch.patch.contains("+one"), "{}", patch.patch);
    assert_eq!(patch.untracked, ["b.txt"]);
    repo.git(&["commit", "-q", "-m", "first"]);
    repo.write("a.txt", "two\n");
    let patch = repo
        .op(Patch::start(
            &repo.root(),
            PatchOf::Staged,
            &Hide::nothing(),
        ))
        .unwrap();
    assert!(patch.patch.is_empty() && patch.untracked.is_empty());
    let patch = repo
        .op(Patch::start(
            &repo.root(),
            PatchOf::WorkTree,
            &Hide::nothing(),
        ))
        .unwrap();
    assert!(patch.patch.contains("-one\n+two"), "{}", patch.patch);
    let head = repo.git(&["rev-parse", "HEAD"]);
    let commit =
        localixd_contracts::ext::git::CommitHash::try_from(head.trim().to_owned()).unwrap();
    let shown = repo
        .op(Show::start(&repo.root(), &commit, &Hide::nothing()))
        .unwrap();
    assert!(
        shown.text.contains("first") && shown.text.contains("+one"),
        "{}",
        shown.text
    );
}
