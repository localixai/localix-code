//! Tests of `repo` against a real repository in a temporary folder: a folder made a repository,
//! files staged, committed, a change block staged alone, an untracked file discarded, a rename
//! unstaged, and a merge in conflict seen as one, each told as a snapshot.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

use super::super::act::{Act, Hunk, HunkAction, Trash};
use super::super::diff::Section;
use super::super::hunk::Block;
use super::super::op::{Limit, Op, check};
use super::super::run::Git;
use super::super::state::{Operation, Repo as Kind, Snapshot};
use super::Repo;
use crate::testing::Scratch;

/// Long enough for a few Git commands on a busy machine.
const SOON: Duration = Duration::from_secs(30);

/// The first snapshot told that is not busy and that `wanted` takes.
fn until(told: &Receiver<Arc<Snapshot>>, wanted: impl Fn(&Snapshot) -> bool) -> Arc<Snapshot> {
    let deadline = Instant::now() + SOON;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let snap = told
            .recv_timeout(left)
            .expect("no snapshot came that was wanted");
        if snap.state.busy.is_none() && wanted(&snap) {
            return snap;
        }
    }
}

fn paths(group: &[super::super::state::Entry]) -> Vec<(&str, &str)> {
    (group.iter())
        .map(|entry| (entry.path.as_str(), entry.status.as_str()))
        .collect()
}

fn trash() -> Trash {
    Arc::new(|path: &Path| std::fs::remove_file(path).map_err(|why| why.to_string()))
}

fn run(repo: &Repo, words: &str) {
    let snap = repo.last().expect("no snapshot yet");
    let op: Op = serde_json::from_str(words).unwrap();
    let checked = check(op, &snap).unwrap_or_else(|why| panic!("{words}: {why}"));
    repo.act(Act::Op {
        checked,
        trash: trash(),
    });
}

fn git(dir: &Path, args: &[&str]) {
    let ran = Git::find(dir)
        .unwrap()
        .write(args, Limit::Local, &[])
        .unwrap();
    assert!(ran.ok, "git {args:?}: {}{}", ran.err, ran.out);
}

#[test]
fn a_repository_is_made_changed_and_read_through_its_worker() {
    let dir = Scratch::new();
    dir.file("a.txt", "one\ntwo\nthree\n");
    dir.file("old.txt", "x\n");
    let repo = Repo::open(dir.path(), |_| "file");
    let (tell, told) = sync_channel(256);
    let _listening = repo.listen(move |snap| {
        let _ = tell.try_send(Arc::new(snap.clone()));
    });
    repo.refresh();
    until(&told, |snap| snap.state.repo == Kind::None);
    run(&repo, r#"{"op":"init"}"#);
    until(&told, |snap| snap.state.repo == Kind::Ok);
    git(dir.path(), &["config", "user.name", "Test"]);
    git(dir.path(), &["config", "user.email", "test@example.com"]);
    git(dir.path(), &["config", "commit.gpgsign", "false"]);
    run(&repo, r#"{"op":"stage-all"}"#);
    until(&told, |snap| snap.state.groups.staged.len() == 2);
    run(
        &repo,
        r#"{"op":"commit","message":"first","amend":false,"tracked":false}"#,
    );
    let committed = until(&told, |snap| snap.state.last_commit.is_some());
    assert_eq!(
        committed.state.last_commit.as_ref().unwrap().summary,
        "first"
    );
    assert!(committed.state.groups.staged.is_empty());

    dir.file("a.txt", "one\nTWO\nthree\nfour\n");
    dir.file("n.txt", "new\n");
    git(dir.path(), &["mv", "old.txt", "new.txt"]);
    repo.refresh();
    let changed = until(&told, |snap| snap.state.groups.changes.len() == 2);
    assert_eq!(
        paths(&changed.state.groups.changes),
        [("a.txt", "M"), ("n.txt", "U")]
    );
    assert_eq!(
        changed.state.groups.staged[0].from.as_deref(),
        Some("old.txt")
    );
    assert_eq!(changed.state.groups.changes[0].added, Some(2));
    assert_eq!(changed.state.groups.changes[1].added, Some(1));

    // The first change block alone is staged: the file is then in both groups.
    let (stale, _) = sync_channel::<()>(1);
    repo.act(Act::Hunk(Hunk {
        action: HunkAction::Stage,
        section: Section::Changes,
        path: "a.txt".into(),
        from: None,
        block: Block {
            old_start: 2,
            old_lines: 1,
            new_start: 2,
            new_lines: 1,
            lines: vec!["-two".into(), "+TWO".into()],
        },
        stale: Box::new(move || {
            let _ = stale.try_send(());
        }),
    }));
    let split = until(&told, |snap| snap.state.groups.staged.len() == 2);
    assert_eq!(
        paths(&split.state.groups.staged),
        [("a.txt", "M"), ("new.txt", "R")]
    );
    assert_eq!(split.state.groups.staged[0].added, Some(1));
    assert_eq!(split.state.groups.changes[0].added, Some(1));

    run(&repo, r#"{"op":"discard","paths":["n.txt"]}"#);
    until(&told, |snap| snap.state.groups.changes.len() == 1);
    assert!(!dir.path().join("n.txt").exists());
    run(&repo, r#"{"op":"unstage","paths":["new.txt"]}"#);
    let unstaged = until(&told, |snap| {
        paths(&snap.state.groups.staged) == [("a.txt", "M")]
    });
    assert!(paths(&unstaged.state.groups.changes).contains(&("new.txt", "U")));
    assert!(paths(&unstaged.state.groups.changes).contains(&("old.txt", "D")));

    // A merge whose sides changed the same line is in conflict.
    run(
        &repo,
        r#"{"op":"commit","message":"","amend":true,"tracked":true}"#,
    );
    until(&told, |snap| {
        snap.state.groups.staged.is_empty() && !snap.state.groups.changes.is_empty()
    });
    git(dir.path(), &["add", "-A"]);
    git(dir.path(), &["commit", "-q", "-m", "second"]);
    git(dir.path(), &["switch", "-q", "-c", "other"]);
    dir.file("a.txt", "ONE\n");
    git(dir.path(), &["commit", "-q", "-am", "theirs"]);
    git(dir.path(), &["switch", "-q", "-"]);
    dir.file("a.txt", "uno\n");
    git(dir.path(), &["commit", "-q", "-am", "ours"]);
    let merged = Git::find(dir.path())
        .unwrap()
        .write(&["merge", "other"], Limit::Local, &[]);
    assert!(!merged.unwrap().ok, "the merge was to conflict");
    repo.refresh();
    let conflict = until(&told, |snap| !snap.state.groups.conflicts.is_empty());
    assert_eq!(paths(&conflict.state.groups.conflicts), [("a.txt", "!")]);
    assert_eq!(conflict.state.operation, Some(Operation::Merge));
    assert_eq!(conflict.state.branches.len(), 2);
}
