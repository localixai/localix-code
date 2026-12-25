//! What a client reads of a repository beyond the files' states, on a real repository: a
//! folder's counts, the operation under way, the remote a push goes to and what is ignored; a
//! diff with the whole file and a staged rename; a block staged, unstaged and reverted, or
//! refused once it moved; the changes as one patch and a commit as git shows it, of the folder
//! alone.

use localixd_contracts::ext::git::{
    CommitHash, GitBlock, GitBlockAction, GitErrorKind, GitLines, GitOperation, PatchOf,
};
use localixd_contracts::wire::Count;
use localixd_git::{Apply, Asking, Diff, Hide, Patch, Show, Shown};

use crate::support::{Repo, entry, flavor, kind, root};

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
    // The untracked file's lines are the shell's to count (`localixd::git`): git counts none.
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

/// Git's own settings of the names in a diff are the person's: one that leaves out `a/` and `b/`
/// must not make `git apply` strip the file's folder and change another file of the same name.
#[test]
fn a_block_is_applied_to_its_own_file_when_the_config_leaves_out_the_prefixes() {
    let repo = Repo::committed();
    repo.write("src/a.txt", "one\n");
    repo.git(&["add", "src/a.txt"]);
    repo.git(&["commit", "-q", "-m", "second"]);
    repo.git(&["config", "diff.noprefix", "true"]);
    let changed = block((1, 1), (1, 1), &["-one", "+ONE"]);
    for path in ["src/a.txt", "a.txt"] {
        repo.write(path, "ONE\n");
        repo.op(Apply::start(
            &repo.root(),
            (&entry(path), None),
            GitBlockAction::Stage,
            changed.clone(),
            &Hide::nothing(),
        ))
        .unwrap();
        let staged = repo.git(&["diff", "--cached", "--name-only"]);
        assert_eq!(staged, format!("{path}\n"));
        repo.git(&["reset", "-q", "--hard"]);
    }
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
    let commit = CommitHash::try_from(head.trim().to_owned()).unwrap();
    let shown = repo
        .op(Show::start(&repo.root(), &commit, &Hide::nothing()))
        .unwrap();
    assert!(
        shown.text.contains("first") && shown.text.contains("+one"),
        "{}",
        shown.text
    );
}

/// What a commit shows a folder inside its repository: its header and the folder's own changes,
/// with the daemon's folder in that repository too; a hash that is no commit's shows nothing.
#[test]
fn a_commit_shows_a_folder_its_own_changes_and_no_other_object() {
    let repo = Repo::committed();
    repo.write("app/a.txt", "mine\n");
    repo.write("other/b.txt", "theirs\n");
    repo.git(&["add", "app", "other"]);
    repo.git(&["commit", "-q", "-m", "both"]);
    repo.write("other/b.txt", "theirs again\n");
    repo.git(&["commit", "-q", "-am", "elsewhere"]);
    let app = root(&repo.path.join("app"));
    let hash = |name: &str| {
        let said = repo.git(&["rev-parse", name]);
        CommitHash::try_from(said.trim().to_owned()).unwrap()
    };
    let own = repo.path.join(".localixd").to_str().unwrap().to_owned();
    for hide in [Hide::nothing(), Hide::new([own], flavor())] {
        let show = |at, name| repo.op(Show::start(at, &hash(name), &hide));
        let both = show(&app, "HEAD~").unwrap().text;
        assert!(both.contains("both") && both.contains("+mine"), "{both}");
        assert!(
            !both.contains("theirs") && !both.contains("b.txt"),
            "{both}"
        );
        let elsewhere = show(&app, "HEAD").unwrap().text;
        assert!(elsewhere.contains("elsewhere"), "{elsewhere}");
        assert!(!elsewhere.contains("diff --git") && !elsewhere.contains("b.txt"));
        for object in ["HEAD:other/b.txt", "HEAD:other"] {
            assert_eq!(kind(show(&app, object)), GitErrorKind::Failed, "{object}");
        }
        // The repository's top shows a commit whole.
        let whole = show(&repo.root(), "HEAD~").unwrap().text;
        assert!(whole.contains("+mine") && whole.contains("+theirs"));
    }
}

/// A merge that took a branch whole changed nothing against that branch, and is shown as git shows
/// it still: both parents named and what it brought to the first; to a folder it did not touch,
/// the header alone.
#[test]
fn a_merge_is_shown_with_what_it_brought() {
    let repo = Repo::committed();
    repo.write("app/a.txt", "one\n");
    repo.write("other/b.txt", "one\n");
    repo.git(&["add", "app", "other"]);
    repo.git(&["commit", "-q", "-m", "both"]);
    repo.git(&["checkout", "-q", "-b", "side"]);
    repo.write("app/a.txt", "two\n");
    repo.git(&["commit", "-q", "-am", "side"]);
    repo.git(&["checkout", "-q", "-"]);
    repo.git(&["merge", "-q", "--no-ff", "-m", "joined", "side"]);
    let head = repo.git(&["rev-parse", "HEAD"]);
    let commit = CommitHash::try_from(head.trim().to_owned()).unwrap();
    let show = |at: &str| {
        let at = root(&repo.path.join(at));
        repo.op(Show::start(&at, &commit, &Hide::nothing()))
            .unwrap()
            .text
    };
    for touched in ["", "app"] {
        let shown = show(touched);
        assert!(shown.contains("\nMerge: "), "{touched}: {shown}");
        assert!(shown.contains("a.txt | 2 +-"), "{touched}: {shown}");
    }
    let other = show("other");
    assert!(other.contains("joined"), "{other}");
    assert!(
        !other.contains("a.txt") && !other.contains(" | "),
        "{other}"
    );
}
