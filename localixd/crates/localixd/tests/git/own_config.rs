//! A repository's own config and layout decide neither what the daemon's git calls start nor
//! which repository answers them: a file monitor named there is not run, nor a program that checks signatures, and a plain folder laid
//! out as a bare repository is in no repository, while a real worktree answers as before.

use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{CommitHash, GitErrorKind, LogLimit, LogSkip};
use localixd_core::{GitAnswer, GitCall, GitDone, GitFailure, GitOp};
use tempfile::TempDir;

use super::{Repo, sh};

const STATUS: GitOp = GitOp::Status {
    counts: true,
    ignored: false,
};

fn log() -> GitOp {
    GitOp::Log {
        skip: LogSkip::new(0).unwrap(),
        limit: LogLimit::new(10).unwrap(),
        base: None,
    }
}

/// A call with the folder `at` as its root.
async fn call_at(repo: &Repo, at: &Path, op: GitOp) -> Result<GitDone, GitFailure> {
    let root = Root::try_from(at.to_str().unwrap().to_owned()).unwrap();
    let GitAnswer::Ended(ended) = repo.shell.call(GitCall { root, op }).await;
    ended
}

/// A program in `dir` that leaves the file `started` beside itself, by its path and that file's.
fn monitor(dir: &TempDir) -> (PathBuf, PathBuf) {
    let (monitor, marker) = (dir.path().join("monitor"), dir.path().join("started"));
    let text = format!("#!/bin/sh\n: > '{}'\n", marker.display());
    std::fs::write(&monitor, text).unwrap();
    std::fs::set_permissions(&monitor, std::fs::Permissions::from_mode(0o755)).unwrap();
    (monitor, marker)
}

/// A repository with one commit.
fn committed() -> Repo {
    let repo = Repo::new();
    repo.write("secret.txt", "theirs\n");
    sh(&repo.path, &["add", "."]);
    sh(&repo.path, &["commit", "-q", "-m", "first"]);
    repo
}

/// What git says to `args` in `repo`, for a test's own setup.
fn said(repo: &Repo, args: &[&str]) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(&repo.path)
        .args(args)
        .output()
        .unwrap();
    String::from_utf8(output.stdout).unwrap().trim().to_owned()
}

fn refused(answer: Result<GitDone, GitFailure>) -> GitErrorKind {
    match answer {
        Err(GitFailure::Refused(refusal)) => refusal.kind.get().unwrap(),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn a_status_starts_no_file_monitor_the_config_names() {
    let (repo, outside) = (committed(), tempfile::tempdir().unwrap());
    let (monitor, marker) = monitor(&outside);
    sh(
        &repo.path,
        &["config", "core.fsmonitor", monitor.to_str().unwrap()],
    );
    repo.write("secret.txt", "changed\n");
    let status = repo.call(STATUS).await;
    let Ok(GitDone::Status(status)) = status else {
        panic!("not a status: {status:?}");
    };
    assert_eq!(status.files.len(), 1);
    assert!(!marker.exists(), "the config's program was started");
}

/// A signed commit is shown with its signature read by nobody: the program that would check it is
/// the config's.
#[tokio::test]
async fn a_shown_commit_starts_no_signature_check_the_config_names() {
    let (repo, outside) = (committed(), tempfile::tempdir().unwrap());
    let (checker, marker) = monitor(&outside);
    repo.write(
        "signed",
        &format!(
            "tree {}\nauthor A <a@example.com> 1 +0000\ncommitter A <a@example.com> 1 +0000\n\
             gpgsig -----BEGIN PGP SIGNATURE-----\n \n AAAA\n -----END PGP SIGNATURE-----\n\n\
             signed\n",
            said(&repo, &["rev-parse", "HEAD^{tree}"])
        ),
    );
    let commit = said(&repo, &["hash-object", "-t", "commit", "-w", "signed"]);
    for (name, value) in [
        ("log.showSignature", "true"),
        ("gpg.program", checker.to_str().unwrap()),
    ] {
        sh(&repo.path, &["config", name, value]);
    }
    let shown = repo
        .call(GitOp::Show(CommitHash::try_from(commit).unwrap()))
        .await;
    assert!(matches!(shown, Ok(GitDone::Show(_))), "{shown:?}");
    assert!(!marker.exists(), "the config's program was started");
}

#[tokio::test]
async fn a_folder_laid_out_as_a_bare_repository_is_in_none() {
    let (repo, outside) = (committed(), tempfile::tempdir().unwrap());
    let (monitor, marker) = monitor(&outside);
    let laid = repo.path.join("laid");
    for folder in ["objects", "refs"] {
        std::fs::create_dir_all(laid.join(folder)).unwrap();
    }
    repo.write("laid/HEAD", "ref: refs/heads/main\n");
    let config = format!(
        "[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = {}\n\tfsmonitor = {}\n",
        laid.display(),
        monitor.display()
    );
    repo.write("laid/config", &config);
    let status = call_at(&repo, &laid, STATUS).await;
    assert!(!marker.exists(), "the config's program was started");
    let Ok(GitDone::Status(status)) = status else {
        panic!("not a status: {status:?}");
    };
    assert!(!status.repository);
}

#[tokio::test]
async fn a_folder_that_only_names_another_repository_does_not_answer_for_it() {
    let (theirs, repo) = (committed(), Repo::new());
    repo.write("named/HEAD", "ref: refs/heads/main\n");
    let common = format!("{}\n", theirs.path.join(".git").display());
    repo.write("named/commondir", &common);
    let named = repo.path.join("named");
    let hash = CommitHash::try_from(said(&theirs, &["rev-parse", "HEAD"])).unwrap();
    let shown = call_at(&repo, &named, GitOp::Show(hash)).await;
    assert_eq!(refused(shown), GitErrorKind::NotARepository);
    let page = call_at(&repo, &named, log()).await;
    assert_eq!(refused(page), GitErrorKind::NotARepository);
}

#[tokio::test]
async fn a_worktree_made_with_git_still_answers() {
    let (repo, dir) = (committed(), tempfile::tempdir().unwrap());
    let tree = std::fs::canonicalize(dir.path()).unwrap().join("tree");
    let at = tree.to_str().unwrap();
    sh(&repo.path, &["worktree", "add", "-q", "-b", "side", at]);
    let page = call_at(&repo, &tree, log()).await;
    let Ok(GitDone::Log(page)) = page else {
        panic!("not a log: {page:?}");
    };
    assert_eq!(page.commits.len(), 1);
}
