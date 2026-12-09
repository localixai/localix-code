//! Tests of `repo` against a stand-in localixd: a folder read through its worker, a change
//! asked and read after, a refusal told in the person's words, a change block no longer where
//! it was seen told back to its page, and the folder's changes followed (what git ignores and
//! a nested repository's own folder waking nothing).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

use super::super::act::{Act, Hunk, HunkAction};
use super::super::hunk::Block;
use super::super::op::{Op, check};
use super::super::port::fake::Fake;
use super::super::port::{Doing, File, Mark, Paths, Refusal, Status, Why};
use super::super::state::{Repo as Kind, Snapshot};
use super::{Listening, Repo};
use crate::testing::Scratch;

/// Long enough for the worker on a busy machine.
const SOON: Duration = Duration::from_secs(10);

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

/// Every snapshot told until the worker has been quiet a while, so that what comes after is
/// the answer to what the test does next.
fn settle(told: &Receiver<Arc<Snapshot>>) {
    while told.recv_timeout(Duration::from_millis(300)).is_ok() {}
}

fn file(path: &str, index: Mark, worktree: Mark) -> File {
    File {
        path: path.into(),
        from: None,
        index,
        worktree,
        staged: None,
        changed: None,
    }
}

fn status(files: Vec<File>) -> Status {
    Status {
        branch: Some("main".into()),
        head: Some("abc1".into()),
        files,
        ignored: vec!["target/".into()],
        ..Status::default()
    }
}

/// A worker over a stand-in at a folder of its own: the folder, the stand-in, the worker,
/// and what it tells while the listening lives.
struct Worker {
    _dir: Scratch,
    root: PathBuf,
    fake: Arc<Fake>,
    repo: Repo,
    told: Receiver<Arc<Snapshot>>,
    _listening: Listening,
}

fn worker() -> Worker {
    let dir = Scratch::new();
    let root = dir.path().canonicalize().unwrap();
    let fake = Fake::new();
    let repo = Repo::with(Arc::clone(&fake) as _, &root, |_| "file");
    let (tell, told) = sync_channel(256);
    let listening = repo.listen(move |snap| {
        let _ = tell.try_send(Arc::new(snap.clone()));
    });
    Worker {
        _dir: dir,
        root,
        fake,
        repo,
        told,
        _listening: listening,
    }
}

fn run(repo: &Repo, words: &str) {
    let snap = repo.last().expect("no snapshot yet");
    let op: Op = serde_json::from_str(words).unwrap();
    let checked = check(op, &snap).unwrap_or_else(|why| panic!("{words}: {why}"));
    repo.act(Act::Op(checked));
}

#[test]
fn a_folder_is_read_changed_and_read_again_through_its_worker() {
    let worker = worker();
    let Worker {
        root,
        fake,
        repo,
        told,
        ..
    } = &worker;
    repo.refresh();
    until(told, |snap| snap.state.repo == Kind::None);
    run(repo, r#"{"op":"init"}"#);
    assert_eq!(fake.asked_by(1, SOON), [Doing::Init]);

    let changed = file("a.txt", Mark::Unmodified, Mark::Modified);
    fake.set(root, status(vec![changed]));
    repo.refresh();
    let read = until(told, |snap| snap.state.repo == Kind::Ok);
    assert_eq!(read.state.groups.changes[0].path, "a.txt");
    run(repo, r#"{"op":"stage","paths":["a.txt"]}"#);
    let staged = file("a.txt", Mark::Modified, Mark::Unmodified);
    fake.set(root, status(vec![staged]));
    until(told, |snap| snap.state.groups.staged.len() == 1);
    assert_eq!(
        fake.asked()[1],
        Doing::Stage(Paths::These(vec!["a.txt".into()]))
    );
}

#[test]
fn a_refusal_is_told_until_the_next_operation() {
    let worker = worker();
    let Worker {
        root,
        fake,
        repo,
        told,
        ..
    } = &worker;
    fake.set(
        root,
        status(vec![file("a.txt", Mark::Modified, Mark::Unmodified)]),
    );
    repo.refresh();
    until(told, |snap| snap.state.repo == Kind::Ok);
    *crate::lock(&fake.refuse) = Some(Refusal::new(Why::NoIdentity, "who are you"));
    run(
        repo,
        r#"{"op":"commit","message":"first","amend":false,"tracked":false}"#,
    );
    let refused = until(told, |snap| snap.state.error.is_some());
    let error = refused.state.error.as_ref().unwrap();
    assert!(
        error.hint.as_deref().unwrap().contains("user.email"),
        "{error:?}"
    );
    run(repo, r#"{"op":"fetch"}"#);
    until(told, |snap| snap.state.error.is_none());
}

#[test]
fn a_block_no_longer_where_it_was_seen_changes_nothing_and_is_told_back() {
    let worker = worker();
    let Worker {
        root,
        fake,
        repo,
        told,
        ..
    } = &worker;
    fake.set(
        root,
        status(vec![file("a.txt", Mark::Unmodified, Mark::Modified)]),
    );
    repo.refresh();
    until(told, |snap| snap.state.repo == Kind::Ok);
    *crate::lock(&fake.refuse) = Some(Refusal::new(Why::Stale, "moved"));
    let (stale, was_stale) = sync_channel::<()>(1);
    repo.act(Act::Hunk(Hunk {
        action: HunkAction::Stage,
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
    was_stale.recv_timeout(SOON).expect("the page was told");
    let after = until(told, |_| true);
    assert!(after.state.error.is_none());
    assert!(matches!(fake.asked()[0], Doing::Apply { .. }));
}

#[test]
fn the_folders_changes_wake_a_read_unless_git_ignores_them() {
    let worker = worker();
    let Worker {
        root,
        fake,
        repo,
        told,
        ..
    } = &worker;
    fake.set(root, status(vec![]));
    repo.refresh();
    until(told, |snap| snap.state.repo == Kind::Ok);
    settle(told);
    let changed = vec![file("src/a.rs", Mark::Unmodified, Mark::Modified)];
    fake.set(root, status(changed));
    // What git ignores and a nested repository's own folder wake nothing...
    fake.tell(
        root,
        Some(&["target/debug".into(), "api/.git".into()]),
        false,
    );
    let quiet = told.recv_timeout(Duration::from_millis(800));
    assert!(quiet.is_err(), "nothing was to be read");
    // ...a folder of the work tree does, and so does the repository's own change.
    fake.tell(root, Some(&["src".into()]), false);
    until(told, |snap| snap.state.groups.changes.len() == 1);
    fake.set(root, status(vec![]));
    fake.tell(root, Some(&[]), true);
    until(told, |snap| snap.state.groups.changes.is_empty());
}
