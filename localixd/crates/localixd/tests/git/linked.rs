//! The daemon's own folder kept elsewhere, its name in the repository a link to it.

use std::collections::BTreeMap;

use localixd::git::GitShell;
use localixd_core::{GitOp, GitPaths};
use tempfile::TempDir;

use super::{Repo, entries};

/// The daemon goes by that link to its folder, so no change removes it: a folder made in its
/// place would be the daemon's at its next start.
#[tokio::test]
async fn a_link_to_the_daemons_own_folder_is_hidden_as_the_folder_is() {
    let kept = TempDir::new().unwrap();
    let mut repo = Repo::new();
    let own = repo.path.join(".localixd");
    std::os::unix::fs::symlink(kept.path(), &own).unwrap();
    let home = kept.path().to_string_lossy().into_owned();
    let env = BTreeMap::from([
        ("PATH".to_owned(), std::env::var("PATH").unwrap()),
        ("HOME".to_owned(), home),
    ]);
    repo.shell = GitShell::new(&own, &env);
    for paths in [
        GitPaths::Some(entries(&[".localixd"])),
        GitPaths::Some(entries(&[".LOCALIXD"])),
        GitPaths::All,
    ] {
        let discard = GitOp::Discard {
            paths,
            trash: false,
        };
        drop(repo.call(discard.clone()).await);
        assert!(own.is_symlink(), "{discard:?}");
    }
    assert_eq!(repo.files().await, vec![], "listed");
}
