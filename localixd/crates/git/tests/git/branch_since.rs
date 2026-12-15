//! What a branch holds against another, on a real repository: its commits the base does not
//! hold, as a page of the log and as one patch since the merge base, a base that names nothing
//! refused; and the remote's address a status gives, never with the password in it.

use localixd_contracts::ext::git::{GitErrorKind, LogLimit, LogSkip, PatchOf};
use localixd_git::{Asking, Hide, Log, Patch};

use crate::support::{Repo, branch, kind};

/// A repository on `feature`, two commits past `main`, while `main` moved on by one of its own.
fn feature() -> Repo {
    let repo = Repo::committed();
    repo.git(&["branch", "-M", "main"]);
    repo.git(&["switch", "-q", "-c", "feature"]);
    repo.write("f.txt", "feature one\n");
    repo.git(&["add", "f.txt"]);
    repo.git(&["commit", "-q", "-m", "feature one"]);
    repo.write("f.txt", "feature two\n");
    repo.git(&["commit", "-q", "-am", "feature two"]);
    repo.git(&["switch", "-q", "main"]);
    repo.write("m.txt", "main only\n");
    repo.git(&["add", "m.txt"]);
    repo.git(&["commit", "-q", "-m", "main only"]);
    repo.git(&["switch", "-q", "feature"]);
    repo
}

#[test]
fn a_branchs_log_since_a_base_holds_only_its_own_commits() {
    let repo = feature();
    let page = |base: Option<&str>| {
        let step = Log::start(
            &repo.root(),
            LogSkip::new(0).unwrap(),
            LogLimit::new(10).unwrap(),
            base.map(branch),
        );
        let page = repo.op(step).unwrap();
        page.commits
            .into_iter()
            .map(|c| c.subject)
            .collect::<Vec<_>>()
    };
    assert_eq!(page(Some("main")), ["feature two", "feature one"]);
    assert_eq!(page(None), ["feature two", "feature one", "first"]);
    let unknown = repo.op(Log::start(
        &repo.root(),
        LogSkip::new(0).unwrap(),
        LogLimit::new(10).unwrap(),
        Some(branch("nowhere")),
    ));
    assert_eq!(kind(unknown), GitErrorKind::UnknownBranch);
}

#[test]
fn a_branchs_patch_since_a_base_is_its_commits_not_the_bases_nor_the_work_tree() {
    let repo = feature();
    repo.write("a.txt", "not committed\n");
    let since =
        |base: &str| Patch::start(&repo.root(), PatchOf::Since(branch(base)), &Hide::nothing());
    let patch = repo.op(since("main")).unwrap();
    assert!(patch.patch.contains("+feature two"), "{}", patch.patch);
    assert!(!patch.patch.contains("main only"), "{}", patch.patch);
    assert!(!patch.patch.contains("not committed"), "{}", patch.patch);
    assert_eq!(patch.untracked, Vec::<String>::new());
    assert_eq!(kind(repo.op(since("nowhere"))), GitErrorKind::UnknownBranch);
}

#[test]
fn a_status_gives_the_remotes_address_without_its_password() {
    let repo = Repo::committed();
    repo.git(&[
        "remote",
        "add",
        "origin",
        "https://ana:ghp_secret@github.com/ana/shop.git",
    ]);
    let status = repo
        .status(&repo.root(), &Hide::nothing(), Asking::default())
        .unwrap();
    assert_eq!(status.remote.as_deref(), Some("origin"));
    assert_eq!(
        status.remote_url.as_deref(),
        Some("https://github.com/ana/shop.git")
    );
}
