//! Git not there: a shell given none, and a machine with none on its `PATH`, each said as such.

use std::collections::BTreeMap;

use localixd::git::GitShell;
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::GitErrorKind;
use localixd_core::{GitAnswer, GitCall, GitFailure, GitOp};

#[tokio::test]
async fn a_shell_given_no_git_fails_the_call_rather_than_hide_nothing() {
    let (mailbox, mut mail) = tokio::sync::mpsc::channel(1);
    let root = Root::try_from("/".to_owned()).unwrap();
    let ask = localixd_contracts::frame::AskId::new(1);
    let call = GitCall {
        root,
        op: GitOp::Status {
            counts: false,
            ignored: false,
        },
    };
    localixd::git::git(mailbox, ask, None, call).await;
    match mail.recv().await {
        Some(localixd::shell::Mail::Input(localixd_core::Input::Git(
            _,
            GitAnswer::Ended(Err(GitFailure::Failed(words))),
        ))) => assert!(words.contains("not set up"), "{words}"),
        other => panic!("not a failure: {other:?}"),
    }
}

#[tokio::test]
async fn a_machine_without_git_is_refused_as_such() {
    let dir = tempfile::tempdir().unwrap();
    let env = BTreeMap::from([("PATH".to_owned(), "/nowhere".to_owned())]);
    let shell = GitShell::new(&dir.path().join(".localixd"), &env);
    let root = Root::try_from(dir.path().to_string_lossy().into_owned()).unwrap();
    let op = GitOp::Status {
        counts: false,
        ignored: false,
    };
    let GitAnswer::Ended(ended) = shell.call(GitCall { root, op }).await;
    match ended {
        Err(GitFailure::Refused(refusal)) => assert_eq!(refusal.kind, GitErrorKind::NoGit),
        other => panic!("not refused as no git: {other:?}"),
    }
}
