//! The changes a client makes beyond single paths, on a real repository: everything under a
//! folder staged, unstaged or thrown away (untracked files answered for the trash when asked),
//! a commit amended or made of every tracked file, the last commit undone, a branch made, a
//! folder made a repository, and a fetch, a pull and a push against a remote on disk.

use localixd_contracts::ext::git::GitErrorKind;
use localixd_git::{
    Asking, Commit, Discard, Everything, Hide, Making, Once, Reach, Remote, Uncommit, Whole,
};

use crate::support::{Repo, branch, kind, message, paths};

fn whole(repo: &Repo, what: Everything) -> Vec<String> {
    repo.op(Whole::start(&repo.root(), what, &Hide::nothing()))
        .unwrap()
}

#[test]
fn everything_staged_unstaged_and_thrown_away_untracked_left_for_the_trash() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    repo.write("dir/new.txt", "new\n");
    assert_eq!(whole(&repo, Everything::Stage), Vec::<String>::new());
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"]),
        "a.txt\ndir/new.txt\n"
    );
    assert_eq!(whole(&repo, Everything::Unstage), Vec::<String>::new());
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
    let left = whole(&repo, Everything::Discard { trash: true });
    assert_eq!(left, ["dir"]);
    assert_eq!(repo.read("a.txt").as_deref(), Some("one\n"));
    assert!(
        repo.read("dir/new.txt").is_some(),
        "the shell trashes it, not git"
    );
    assert_eq!(
        whole(&repo, Everything::Discard { trash: false }),
        Vec::<String>::new()
    );
    assert!(repo.read("dir/new.txt").is_none());
}

#[test]
fn unstaging_everything_before_the_first_commit() {
    let repo = Repo::new(true);
    repo.write("a.txt", "one\n");
    repo.git(&["add", "a.txt"]);
    assert_eq!(whole(&repo, Everything::Unstage), Vec::<String>::new());
    assert_eq!(repo.git(&["ls-files"]), "");
    // Nothing staged at all is no failure either.
    assert_eq!(whole(&repo, Everything::Unstage), Vec::<String>::new());
}

#[test]
fn a_discard_by_paths_answers_its_untracked_files_for_the_trash() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    repo.write("new.txt", "new\n");
    let left = repo
        .op(Discard::start(
            &repo.root(),
            &paths(&["a.txt", "new.txt"]),
            true,
            &Hide::nothing(),
        ))
        .unwrap();
    assert_eq!(left, ["new.txt"]);
    assert_eq!(repo.read("a.txt").as_deref(), Some("one\n"));
    assert!(repo.read("new.txt").is_some());
}

#[test]
fn a_commit_of_every_tracked_file_then_amended_with_and_without_a_message() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    repo.write("untracked.txt", "x\n");
    let commit = |making, all| repo.op(Commit::start(&repo.root(), making, all, &Hide::nothing()));
    commit(Making::New(message("tracked")), true).unwrap();
    assert_eq!(
        repo.git(&["show", "--name-only", "--format=", "HEAD"]),
        "a.txt\n"
    );
    commit(Making::Amend(Some(message("renamed"))), false).unwrap();
    assert_eq!(repo.git(&["log", "-1", "--format=%s"]), "renamed\n");
    commit(Making::Amend(None), false).unwrap();
    assert_eq!(repo.git(&["log", "-1", "--format=%s"]), "renamed\n");
    assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]), "2\n");
    let fresh = Repo::new(true);
    let amend = fresh.op(Commit::start(
        &fresh.root(),
        Making::Amend(None),
        false,
        &Hide::nothing(),
    ));
    assert_eq!(kind(amend), GitErrorKind::NoCommit);
}

#[test]
fn the_last_commit_undone_its_changes_left_staged_the_first_too() {
    let repo = Repo::committed();
    repo.write("a.txt", "two\n");
    repo.git(&["commit", "-q", "-am", "second"]);
    repo.op(Uncommit::start(&repo.root())).unwrap();
    assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]), "1\n");
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "a.txt\n");
    repo.git(&["commit", "-q", "-m", "again"]);
    repo.op(Uncommit::start(&repo.root())).unwrap();
    repo.op(Uncommit::start(&repo.root())).unwrap();
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"]),
        "a.txt\nold name.txt\n"
    );
    assert_eq!(
        kind(repo.op(Uncommit::start(&repo.root()))),
        GitErrorKind::NoCommit
    );
}

#[test]
fn a_branch_made_and_a_folder_made_a_repository() {
    let repo = Repo::committed();
    repo.op(Once::branch(&repo.root(), &branch("feature")))
        .unwrap();
    assert_eq!(repo.git(&["branch", "--show-current"]), "feature\n");
    let folder = Repo::folder();
    folder.op(Once::init(&folder.root())).unwrap();
    assert!(folder.path.join(".git").is_dir());
}

#[test]
fn a_remote_fetched_pushed_to_and_pulled_from_and_none_refused() {
    let repo = Repo::committed();
    let reach = |repo: &Repo, reach| repo.op(Remote::start(&repo.root(), reach));
    assert_eq!(kind(reach(&repo, Reach::Push)), GitErrorKind::NoRemote);
    let bare = tempfile::tempdir().unwrap();
    let bare_path = crate::support::real(bare.path());
    crate::support::sh(&bare_path, &["init", "-q", "--bare", "-b", "main"]);
    repo.git(&["remote", "add", "origin", bare_path.to_str().unwrap()]);
    // No upstream yet: the push goes to origin and makes it the upstream.
    reach(&repo, Reach::Push).unwrap();
    assert_eq!(
        repo.git(&["rev-parse", "--abbrev-ref", "@{u}"]),
        "origin/main\n"
    );
    reach(&repo, Reach::Fetch).unwrap();
    reach(&repo, Reach::Pull).unwrap();
    let status = |repo: &Repo| {
        repo.status(&repo.root(), &Hide::nothing(), Asking::default())
            .unwrap()
    };
    assert_eq!(status(&repo).remote.as_deref(), Some("origin"));
    repo.git(&["remote", "set-head", "origin", "main"]);
    assert_eq!(status(&repo).default_branch.as_deref(), Some("main"));
    repo.git(&["remote", "set-head", "origin", "--delete"]);
    assert_eq!(status(&repo).default_branch, None);
}
