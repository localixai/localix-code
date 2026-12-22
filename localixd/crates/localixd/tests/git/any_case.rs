//! The daemon's own folder in a repository, named in another case of its letters.

use std::process::Command;

use localixd_core::{GitFailure, GitOp, GitPaths};

use super::{Repo, entries};

/// Where the disk ignores case, another case of the daemon's folder's name is that folder: no
/// diff shows a file of it, no change stages, puts back or removes one.
#[tokio::test]
async fn the_daemons_own_folder_is_hidden_in_any_case_of_its_name() {
    let repo = Repo::new();
    repo.write(".localixd/token", "dummy\n");
    if !repo.path.join(".LOCALIXD").exists() {
        return;
    }
    let named = ".LOCALIXD/token";
    let diff = GitOp::Diff {
        path: entries(&[named]).remove(0),
        staged: false,
        whole: false,
        from: None,
    };
    assert_eq!(
        repo.call(diff).await,
        Err(GitFailure::Hidden {
            path: named.to_owned()
        })
    );
    let paths = || GitPaths::Some(entries(&[named, ".LOCALIXD"]));
    drop(repo.call(GitOp::Stage(paths())).await);
    let listed = Command::new("git")
        .arg("-C")
        .arg(&repo.path)
        .args(["ls-files", "--cached"])
        .output()
        .unwrap();
    assert_eq!(String::from_utf8(listed.stdout).unwrap(), "", "staged");
    let discard = GitOp::Discard {
        paths: paths(),
        trash: false,
    };
    drop(repo.call(discard).await);
    assert!(repo.path.join(".localixd/token").exists(), "discarded");
}
